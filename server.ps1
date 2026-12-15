param(
  [ValidateRange(1024, 65535)]
  [int]$Port = 8765,
  [string]$DataDirectory = "",
  [string]$BindAddress = "127.0.0.1"
)

$ErrorActionPreference = "Stop"
$script:ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($DataDirectory)) { $DataDirectory = Join-Path $script:ProjectRoot "data" }
$script:DataDirectory = $DataDirectory
$script:DataPath = Join-Path $script:DataDirectory "dukacare.json"
$script:Sessions = @{}
$script:PersistenceFailed = $false
$script:DatabaseRevision = [long]0
$script:SessionLifetime = [TimeSpan]::FromHours(8)
$script:PasswordIterations = 240000
$script:DatabaseMode = if ([string]::IsNullOrWhiteSpace($env:DUKACARE_DATABASE_MODE)) { "json" } else { $env:DUKACARE_DATABASE_MODE.Trim().ToLowerInvariant() }
if ($script:DatabaseMode -notin @("json", "postgres")) { throw "DUKACARE_DATABASE_MODE must be 'json' or 'postgres'." }
if ($script:DatabaseMode -eq "postgres" -and $env:PORT) {
  $environmentPort = 0
  if (-not [int]::TryParse($env:PORT, [ref]$environmentPort) -or $environmentPort -lt 1024 -or $environmentPort -gt 65535) {
    throw "PORT must be a valid TCP port."
  }
  $Port = $environmentPort
}
$script:BaseUrl = if ($script:DatabaseMode -eq "postgres") { $env:DUKACARE_PUBLIC_ORIGIN.TrimEnd("/") } else { "http://127.0.0.1:$Port" }
$listenHost = if ($BindAddress -in @("+", "*", "0.0.0.0")) { "+" } else { $BindAddress }
$script:ListenUrl = "http://$listenHost`:$Port/"
if ($script:DatabaseMode -eq "postgres") {
  $publicOrigin = $null
  if (-not [Uri]::TryCreate($script:BaseUrl, [UriKind]::Absolute, [ref]$publicOrigin) -or $publicOrigin.Scheme -ne "https" -or $publicOrigin.AbsolutePath -ne "/") {
    throw "DUKACARE_PUBLIC_ORIGIN must be the HTTPS origin used to open this Cloud Run service."
  }
  if ($env:DUKACARE_SECURE_COOKIES -ne "1") { throw "DUKACARE_SECURE_COOKIES=1 is required with PostgreSQL mode." }
}

function New-Id {
  return [Guid]::NewGuid().ToString()
}

function New-PasswordRecord([string]$Password) {
  $salt = New-Object byte[] 16
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($salt) } finally { $random.Dispose() }
  $derive = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($Password, $salt, $script:PasswordIterations)
  try { $hash = $derive.GetBytes(32) } finally { $derive.Dispose() }
  return @{ salt = [Convert]::ToBase64String($salt); passwordHash = [Convert]::ToBase64String($hash) }
}

function Test-Password([string]$Password, [string]$SaltText, [string]$HashText) {
  try {
    $salt = [Convert]::FromBase64String($SaltText)
    $expected = [Convert]::FromBase64String($HashText)
    $derive = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($Password, $salt, $script:PasswordIterations)
    try { $actual = $derive.GetBytes($expected.Length) } finally { $derive.Dispose() }
    $difference = 0
    for ($index = 0; $index -lt $expected.Length; $index++) {
      $difference = $difference -bor ($expected[$index] -bxor $actual[$index])
    }
    return $difference -eq 0
  } catch {
    return $false
  }
}

function Get-PasswordRecord([string]$Password) {
  if ([string]::IsNullOrWhiteSpace($Password) -or $Password.Length -lt 12 -or $Password.Length -gt 200) {
    Throw-ApiError 400 "Password must be between 12 and 200 characters."
  }
  return New-PasswordRecord $Password
}

function Throw-ApiError([int]$Status, [string]$Message) {
  $error = New-Object System.Exception($Message)
  $error.Data["HttpStatus"] = $Status
  throw $error
}

function Invoke-DatabaseStore(
  [ValidateSet("load", "save")]
  [string]$Operation,
  [string]$InputJson = "",
  [long]$ExpectedRevision = 0
) {
  $toolPath = $env:DUKACARE_DATA_STORE
  if ([string]::IsNullOrWhiteSpace($toolPath) -or -not (Test-Path -LiteralPath $toolPath -PathType Leaf)) {
    throw "The Cloud SQL data-store helper is missing. Build and run the provided Docker image."
  }
  $process = New-Object System.Diagnostics.Process
  $process.StartInfo.FileName = $toolPath
  $process.StartInfo.Arguments = if ($Operation -eq "save") { "$Operation $ExpectedRevision" } else { $Operation }
  $process.StartInfo.UseShellExecute = $false
  $process.StartInfo.CreateNoWindow = $true
  $process.StartInfo.RedirectStandardInput = $Operation -eq "save"
  $process.StartInfo.RedirectStandardOutput = $true
  $process.StartInfo.RedirectStandardError = $true
  try {
    if (-not $process.Start()) { throw "Could not start the Cloud SQL data-store helper." }
    if ($Operation -eq "save") {
      $process.StandardInput.Write($InputJson)
      $process.StandardInput.Close()
    }
    $output = $process.StandardOutput.ReadToEnd()
    $errorOutput = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
      if (-not [string]::IsNullOrWhiteSpace($errorOutput)) { Write-Host $errorOutput.Trim() -ForegroundColor Red }
      throw "Cloud SQL data-store operation failed."
    }
    return $output
  } finally {
    $process.Dispose()
  }
}

function New-DefaultData {
  $products = @(
    @{ id = (New-Id); name = "Paracetamol 500mg"; category = "Pain relief"; sku = "MED-001"; stock = 120; price = 2500; expiry = "2027-08"; icon = "Rx"; tone = "thumb-blue" },
    @{ id = (New-Id); name = "Vitamin C 1000mg"; category = "Vitamins"; sku = "MED-014"; stock = 8; price = 12000; expiry = "2027-03"; icon = "C"; tone = "thumb-orange" },
    @{ id = (New-Id); name = "Amoxicillin 250mg"; category = "Antibiotics"; sku = "MED-026"; stock = 4; price = 8500; expiry = "2027-01"; icon = "Rx"; tone = "thumb-purple" },
    @{ id = (New-Id); name = "ORS Sachets"; category = "First aid"; sku = "MED-008"; stock = 65; price = 1500; expiry = "2027-12"; icon = "ORS"; tone = "thumb-blue" },
    @{ id = (New-Id); name = "Cetirizine 10mg"; category = "Allergy"; sku = "MED-019"; stock = 32; price = 4000; expiry = "2027-06"; icon = "Rx"; tone = "thumb-purple" },
    @{ id = (New-Id); name = "Zinc tablets"; category = "Vitamins"; sku = "MED-032"; stock = 19; price = 6500; expiry = "2027-02"; icon = "Zn"; tone = "thumb-orange" },
    @{ id = (New-Id); name = "Ibuprofen 400mg"; category = "Pain relief"; sku = "MED-003"; stock = 44; price = 3500; expiry = "2027-10"; icon = "Rx"; tone = "thumb-blue" },
    @{ id = (New-Id); name = "Antiseptic solution"; category = "First aid"; sku = "MED-041"; stock = 15; price = 9000; expiry = "2027-04"; icon = "A"; tone = "thumb-purple" }
  )
  return @{
    users = @()
    branches = @()
    products = $products
    customers = @()
    expenses = @()
    sales = @()
  }
}

function Initialize-Data {
  if ($script:DatabaseMode -eq "postgres") {
    $loadResult = Invoke-DatabaseStore "load"
    try {
      $loadEnvelope = $loadResult | ConvertFrom-Json
      $script:DatabaseRevision = [long]$loadEnvelope.revision
      $storedJson = [string]$loadEnvelope.data
    } catch {
      throw "Could not read the DukaCare revision from Cloud SQL."
    }
    $shouldSave = $false
    if ([string]::IsNullOrWhiteSpace($storedJson)) {
      $script:Data = @{
        users = @()
        branches = @()
        products = @()
        customers = @()
        expenses = @()
        sales = @()
      }
      $shouldSave = $true
    } else {
      try {
        $script:Data = $storedJson | ConvertFrom-Json
        foreach ($collection in @("users", "products", "customers", "expenses", "sales")) {
          if ($null -eq $script:Data.$collection) { throw "The Cloud SQL state is missing a required collection." }
        }
        if ($script:Data.PSObject.Properties.Match("branches").Count -eq 0) {
          $script:Data | Add-Member -MemberType NoteProperty -Name branches -Value @()
          $shouldSave = $true
        }
      } catch {
        throw "Could not read the DukaCare state from Cloud SQL."
      }
    }
    if (@($script:Data.users).Count -eq 0) {
      $managerName = $env:DUKACARE_INITIAL_MANAGER_NAME
      $managerUsername = $env:DUKACARE_INITIAL_MANAGER_USERNAME
      $managerPassword = $env:DUKACARE_INITIAL_MANAGER_PASSWORD
      if ([string]::IsNullOrWhiteSpace($managerName) -or [string]::IsNullOrWhiteSpace($managerUsername) -or [string]::IsNullOrWhiteSpace($managerPassword)) {
        throw "The Cloud SQL state has no manager account. Configure the initial manager secrets before starting the service."
      }
      $manager = New-UserRecord $managerName $managerUsername $managerPassword "manager"
      $script:Data.users = @($script:Data.users) + @($manager)
      $shouldSave = $true
    }
    if ($shouldSave) { Save-Data }
    return
  }

  if (Test-Path -LiteralPath $script:DataPath) {
    try {
      $script:Data = Get-Content -LiteralPath $script:DataPath -Raw | ConvertFrom-Json
      if ($null -eq $script:Data.users) { Throw-ApiError 500 "Data file is missing required fields." }
      if ($script:Data.PSObject.Properties.Match("branches").Count -eq 0) {
        $script:Data | Add-Member -MemberType NoteProperty -Name branches -Value @()
      }
    } catch {
      Write-Host "Could not read the business data file. Check data\dukacare.json and restart." -ForegroundColor Red
      throw
    }
    return
  }

  New-Item -ItemType Directory -Path $script:DataDirectory -Force | Out-Null
  $script:Data = New-DefaultData
  Save-Data
}

function Save-Data {
  $json = ConvertTo-Json -InputObject $script:Data -Depth 20 -Compress
  if ($script:DatabaseMode -eq "postgres") {
    try {
      $revisionText = Invoke-DatabaseStore "save" $json $script:DatabaseRevision
      $script:DatabaseRevision = [long]::Parse($revisionText.Trim())
    } catch {
      $script:PersistenceFailed = $true
      throw
    }
    return
  }
  $temporaryPath = "$($script:DataPath).tmp"
  $encoding = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText($temporaryPath, $json, $encoding)
  Move-Item -LiteralPath $temporaryPath -Destination $script:DataPath -Force
}

function Send-Json($Context, [int]$Status, $Value) {
  $json = ConvertTo-Json -InputObject $Value -Depth 20 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $Context.Response.StatusCode = $Status
  $Context.Response.ContentType = "application/json; charset=utf-8"
  $Context.Response.ContentLength64 = $bytes.Length
  $Context.Response.Headers["Cache-Control"] = "no-store"
  $Context.Response.Headers["X-Content-Type-Options"] = "nosniff"
  $Context.Response.Headers["X-Frame-Options"] = "DENY"
  $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Read-JsonBody($Context) {
  if ($Context.Request.ContentLength64 -gt 65536) { Throw-ApiError 413 "Request is too large." }
  if ($Context.Request.ContentType -notlike "application/json*") { Throw-ApiError 415 "JSON request body required." }
  $reader = New-Object System.IO.StreamReader($Context.Request.InputStream, $Context.Request.ContentEncoding)
  try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
  try { return $text | ConvertFrom-Json } catch { Throw-ApiError 400 "Invalid JSON request body." }
}

function Get-SessionHash([string]$Token) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Token)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { return [Convert]::ToBase64String($sha.ComputeHash($bytes)) } finally { $sha.Dispose() }
}

function New-Session($Context, $User) {
  $bytes = New-Object byte[] 32
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  $token = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
  $activeBranchId = [string]$User.branchId
  if ($User.role -eq "manager" -and @($script:Data.branches).Count -gt 0) {
    $activeBranchId = [string]$script:Data.branches[0].id
  }
  $script:Sessions[(Get-SessionHash $token)] = @{
    userId = $User.id
    activeBranchId = $activeBranchId
    expires = [DateTime]::UtcNow.Add($script:SessionLifetime)
  }
  $secure = if ($env:DUKACARE_SECURE_COOKIES -eq "1") { "; Secure" } else { "" }
  $Context.Response.AppendHeader("Set-Cookie", "DukaCareSession=$token; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800$secure")
}

function Clear-SessionCookie($Context) {
  $secure = if ($env:DUKACARE_SECURE_COOKIES -eq "1") { "; Secure" } else { "" }
  $Context.Response.AppendHeader("Set-Cookie", "DukaCareSession=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0$secure")
}

function Get-CurrentUser($Context) {
  $session = Get-CurrentSession $Context
  if ($null -eq $session) { return $null }
  return $script:Data.users | Where-Object { $_.id -eq $session.userId } | Select-Object -First 1
}

function Get-CurrentSession($Context) {
  $cookie = $Context.Request.Cookies["DukaCareSession"]
  if ($null -eq $cookie -or [string]::IsNullOrWhiteSpace($cookie.Value)) { return $null }
  $key = Get-SessionHash $cookie.Value
  $session = $script:Sessions[$key]
  if ($null -eq $session) { return $null }
  if ($session.expires -le [DateTime]::UtcNow) {
    $script:Sessions.Remove($key)
    return $null
  }
  return $session
}

function Require-User($Context) {
  $user = Get-CurrentUser $Context
  if ($null -eq $user) { Throw-ApiError 401 "Please sign in again." }
  return $user
}

function Require-Manager($Context) {
  $user = Require-User $Context
  if ($user.role -ne "manager") { Throw-ApiError 403 "This page is available to the manager only." }
  return $user
}

function Get-PublicUser($User) {
  return @{ id = $User.id; name = $User.name; username = $User.username; role = $User.role; branchId = [string]$User.branchId; createdAt = [string]$User.createdAt }
}

function New-UserRecord([string]$Name, [string]$Username, [string]$Password, [string]$Role, [string]$BranchId = "") {
  $cleanName = $Name.Trim()
  $cleanUsername = $Username.Trim().ToLowerInvariant()
  if ($cleanName.Length -lt 2 -or $cleanName.Length -gt 80) { Throw-ApiError 400 "Enter a name between 2 and 80 characters." }
  if ($cleanUsername -notmatch "^[a-z0-9._-]{3,30}$") { Throw-ApiError 400 "Username must be 3-30 letters, numbers, dots, dashes, or underscores." }
  if ($script:Data.users | Where-Object { $_.username -eq $cleanUsername }) { Throw-ApiError 409 "That username is already in use." }
  $record = Get-PasswordRecord $Password
  return @{
    id = New-Id; name = $cleanName; username = $cleanUsername; role = $Role
    branchId = $BranchId
    salt = $record.salt; passwordHash = $record.passwordHash
    createdAt = [DateTimeOffset]::Now.ToString("o")
  }
}

function Get-RequiredInteger($Value, [string]$Label, [int]$Minimum) {
  $number = 0
  if (-not [int]::TryParse([string]$Value, [ref]$number) -or $number -lt $Minimum) {
    Throw-ApiError 400 "$Label must be a whole number of at least $Minimum."
  }
  return $number
}

function Get-RequiredText($Value, [string]$Label, [int]$Minimum, [int]$Maximum) {
  $text = [string]$Value
  $text = $text.Trim()
  if ($text.Length -lt $Minimum -or $text.Length -gt $Maximum) { Throw-ApiError 400 "$Label must be between $Minimum and $Maximum characters." }
  return $text
}

function Get-ActiveBranch($Context, $User) {
  $branchId = [string]$User.branchId
  if ($User.role -eq "manager") {
    $session = Get-CurrentSession $Context
    if ($session -and $session.activeBranchId) { $branchId = [string]$session.activeBranchId }
    if (-not $branchId -and @($script:Data.branches).Count -gt 0) { $branchId = [string]$script:Data.branches[0].id }
  }
  if (-not $branchId) { return $null }
  return $script:Data.branches | Where-Object { $_.id -eq $branchId } | Select-Object -First 1
}

function Require-Branch($Context, $User) {
  $branch = Get-ActiveBranch $Context $User
  if ($null -eq $branch) { Throw-ApiError 409 "Create or select a branch before continuing." }
  return $branch
}

function Get-UserData($Context, $User) {
  $branch = Get-ActiveBranch $Context $User
  if ($User.role -eq "manager") {
    $availableBranches = @($script:Data.branches)
  } elseif ($branch) {
    $availableBranches = @($branch)
  } else {
    $availableBranches = @()
  }
  if ($null -eq $branch) {
    return @{
      branches = $availableBranches; currentBranch = $null
      products = @(); customers = @(); expenses = @(); sales = @()
      staff = if ($User.role -eq "manager") { @($script:Data.users | ForEach-Object { Get-PublicUser $_ }) } else { @() }
      ordersToday = 0
    }
  }
  $branchProducts = @($script:Data.products | Where-Object { $_.branchId -eq $branch.id })
  $branchCustomers = @($script:Data.customers | Where-Object { $_.branchId -eq $branch.id })
  $branchSales = @($script:Data.sales | Where-Object { $_.branchId -eq $branch.id })
  $result = @{
    branches = $availableBranches
    currentBranch = $branch
    products = $branchProducts
    customers = $branchCustomers
  }
  if ($User.role -eq "manager") {
    $result.expenses = @($script:Data.expenses | Where-Object { $_.branchId -eq $branch.id })
    $result.sales = $branchSales
    $result.staff = @($script:Data.users | ForEach-Object { Get-PublicUser $_ })
  } else {
    $result.ordersToday = @($branchSales | Where-Object { ([DateTimeOffset]$_.date).LocalDateTime.Date -eq (Get-Date).Date }).Count
  }
  return $result
}

function Send-StaticFile($Context, [string]$Path) {
  $fileName = [System.IO.Path]::GetFileName($Path)
  if ($Path -eq "/") { $fileName = "index.html" }
  if ($fileName -notin @("index.html", "styles.css", "app.js")) { Throw-ApiError 404 "Page not found." }
  $filePath = Join-Path $script:ProjectRoot $fileName
  if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) { Throw-ApiError 404 "Page not found." }
  $contentType = switch ([System.IO.Path]::GetExtension($fileName)) {
    ".html" { "text/html; charset=utf-8" }
    ".css" { "text/css; charset=utf-8" }
    ".js" { "text/javascript; charset=utf-8" }
  }
  $bytes = [System.IO.File]::ReadAllBytes($filePath)
  $Context.Response.StatusCode = 200
  $Context.Response.ContentType = $contentType
  $Context.Response.ContentLength64 = $bytes.Length
  $Context.Response.Headers["Cache-Control"] = "no-store"
  $Context.Response.Headers["X-Content-Type-Options"] = "nosniff"
  $Context.Response.Headers["X-Frame-Options"] = "DENY"
  $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Invoke-Request($Context) {
  try {
    $request = $Context.Request
    $method = $request.HttpMethod.ToUpperInvariant()
    $path = [Uri]::UnescapeDataString($request.Url.AbsolutePath)
    if ($method -in @("POST", "PUT", "DELETE")) {
      $origin = $request.Headers["Origin"]
      if ($origin -and $origin -ne $script:BaseUrl) { Throw-ApiError 403 "Request origin is not allowed." }
      if ($request.Headers["X-DukaCare-Request"] -ne "1") { Throw-ApiError 403 "Request verification failed." }
    }
    if ($method -eq "GET" -and $path -notlike "/api/*") {
      Send-StaticFile $Context $path
      return
    }
    if ($path -eq "/api/status" -and $method -eq "GET") {
      $user = Get-CurrentUser $Context
      Send-Json $Context 200 @{ setupRequired = (@($script:Data.users).Count -eq 0); hasBranches = (@($script:Data.branches).Count -gt 0); user = if ($user) { Get-PublicUser $user } else { $null } }
      return
    }
    if ($path -eq "/api/setup" -and $method -eq "POST") {
      if (@($script:Data.users).Count -ne 0) { Throw-ApiError 409 "Initial manager account has already been created." }
      $body = Read-JsonBody $Context
      $user = New-UserRecord ([string]$body.name) ([string]$body.username) ([string]$body.password) "manager"
      $script:Data.users = @($script:Data.users) + @($user)
      Save-Data
      New-Session $Context $user
      Send-Json $Context 201 @{ user = Get-PublicUser $user }
      return
    }
    if ($path -eq "/api/login" -and $method -eq "POST") {
      $body = Read-JsonBody $Context
      $username = ([string]$body.username).Trim().ToLowerInvariant()
      $user = $script:Data.users | Where-Object { $_.username -eq $username } | Select-Object -First 1
      if ($null -eq $user -or -not (Test-Password ([string]$body.password) $user.salt $user.passwordHash)) {
        Throw-ApiError 401 "Username or password is incorrect."
      }
      New-Session $Context $user
      Send-Json $Context 200 @{ user = Get-PublicUser $user }
      return
    }
    if ($path -eq "/api/logout" -and $method -eq "POST") {
      $cookie = $request.Cookies["DukaCareSession"]
      if ($cookie -and $cookie.Value) { $script:Sessions.Remove((Get-SessionHash $cookie.Value)) }
      Clear-SessionCookie $Context
      Send-Json $Context 200 @{ ok = $true }
      return
    }
    if ($path -eq "/api/me" -and $method -eq "GET") {
      $user = Require-User $Context
      Send-Json $Context 200 @{ user = Get-PublicUser $user }
      return
    }
    if ($path -eq "/api/data" -and $method -eq "GET") {
      $user = Require-User $Context
      Send-Json $Context 200 (Get-UserData $Context $user)
      return
    }
    if ($path -eq "/api/reports" -and $method -eq "GET") {
      $user = Require-Manager $Context
      $branch = Require-Branch $Context $user
      Send-Json $Context 200 @{
        branch = $branch
        sales = @($script:Data.sales | Where-Object { $_.branchId -eq $branch.id })
        expenses = @($script:Data.expenses | Where-Object { $_.branchId -eq $branch.id })
      }
      return
    }
    if ($path -eq "/api/branches" -and $method -eq "POST") {
      $user = Require-Manager $Context
      $body = Read-JsonBody $Context
      $name = Get-RequiredText $body.name "Branch name" 2 80
      if ($script:Data.branches | Where-Object { $_.name -eq $name }) { Throw-ApiError 409 "A branch with that name already exists." }
      $branch = @{
        id = New-Id; name = $name; location = ([string]$body.location).Trim()
        createdAt = [DateTimeOffset]::Now.ToString("o")
      }
      if ($branch.location.Length -gt 120) { Throw-ApiError 400 "Branch location must be 120 characters or fewer." }
      $wasFirstBranch = @($script:Data.branches).Count -eq 0
      $script:Data.branches = @($script:Data.branches) + @($branch)
      if ($wasFirstBranch) {
        foreach ($collection in @("products", "customers", "sales", "expenses")) {
          foreach ($record in @($script:Data.$collection)) {
            if ($record.PSObject.Properties.Match("branchId").Count -eq 0) {
              $record | Add-Member -MemberType NoteProperty -Name branchId -Value $branch.id
            } elseif (-not $record.branchId) {
              $record.branchId = $branch.id
            }
          }
        }
        foreach ($manager in @($script:Data.users | Where-Object { $_.role -eq "manager" -and -not $_.branchId })) {
          if ($manager.PSObject.Properties.Match("branchId").Count -eq 0) {
            $manager | Add-Member -MemberType NoteProperty -Name branchId -Value $branch.id
          } else {
            $manager.branchId = $branch.id
          }
        }
      }
      $session = Get-CurrentSession $Context
      if ($session) { $session.activeBranchId = $branch.id }
      if (-not $user.branchId) { $user.branchId = $branch.id }
      Save-Data
      Send-Json $Context 201 @{ branch = $branch }
      return
    }
    if ($path -eq "/api/branches/select" -and $method -eq "POST") {
      $user = Require-Manager $Context
      $body = Read-JsonBody $Context
      $branch = $script:Data.branches | Where-Object { $_.id -eq [string]$body.branchId } | Select-Object -First 1
      if ($null -eq $branch) { Throw-ApiError 404 "Branch not found." }
      $session = Get-CurrentSession $Context
      $session.activeBranchId = $branch.id
      Send-Json $Context 200 @{ branch = $branch }
      return
    }
    if ($path -eq "/api/users" -and $method -eq "POST") {
      [void](Require-Manager $Context)
      $body = Read-JsonBody $Context
      $branch = $script:Data.branches | Where-Object { $_.id -eq [string]$body.branchId } | Select-Object -First 1
      if ($null -eq $branch) { Throw-ApiError 400 "Choose a valid branch for this worker." }
      $user = New-UserRecord ([string]$body.name) ([string]$body.username) ([string]$body.password) "worker" $branch.id
      $script:Data.users = @($script:Data.users) + @($user)
      Save-Data
      Send-Json $Context 201 @{ user = Get-PublicUser $user }
      return
    }
    if ($path -eq "/api/products" -and $method -eq "POST") {
      $user = Require-Manager $Context
      $branch = Require-Branch $Context $user
      $body = Read-JsonBody $Context
      $name = Get-RequiredText $body.name "Product name" 2 100
      $sku = Get-RequiredText $body.sku "SKU" 2 40
      if ($script:Data.products | Where-Object { $_.sku -eq $sku }) { Throw-ApiError 409 "That SKU already exists." }
      if ([string]$body.expiry -notmatch "^\d{4}-(0[1-9]|1[0-2])$") { Throw-ApiError 400 "Enter a valid expiry month." }
      $product = @{
        id = New-Id; name = $name; category = Get-RequiredText $body.category "Category" 2 40
        sku = $sku; stock = Get-RequiredInteger $body.stock "Stock" 0
        price = Get-RequiredInteger $body.price "Price" 1; expiry = [string]$body.expiry
        branchId = $branch.id; icon = "Rx"; tone = "thumb-blue"
      }
      $script:Data.products = @($script:Data.products) + @($product)
      Save-Data
      Send-Json $Context 201 @{ product = $product }
      return
    }
    if ($path -match "^/api/products/([a-fA-F0-9-]{36})$" -and $method -eq "PUT") {
      $user = Require-Manager $Context
      $branch = Require-Branch $Context $user
      $productId = $Matches[1]
      $product = $script:Data.products | Where-Object { $_.id -eq $productId -and $_.branchId -eq $branch.id } | Select-Object -First 1
      if ($null -eq $product) { Throw-ApiError 404 "Product not found." }
      $body = Read-JsonBody $Context
      $product.name = Get-RequiredText $body.name "Product name" 2 100
      $product.category = Get-RequiredText $body.category "Category" 2 40
      $product.sku = Get-RequiredText $body.sku "SKU" 2 40
      if ($script:Data.products | Where-Object { $_.id -ne $productId -and $_.sku -eq $product.sku }) { Throw-ApiError 409 "That SKU already exists." }
      $product.stock = Get-RequiredInteger $body.stock "Stock" 0
      $product.price = Get-RequiredInteger $body.price "Price" 1
      if ([string]$body.expiry -notmatch "^\d{4}-(0[1-9]|1[0-2])$") { Throw-ApiError 400 "Enter a valid expiry month." }
      $product.expiry = [string]$body.expiry
      Save-Data
      Send-Json $Context 200 @{ product = $product }
      return
    }
    if ($path -match "^/api/products/([a-fA-F0-9-]{36})$" -and $method -eq "DELETE") {
      $user = Require-Manager $Context
      $branch = Require-Branch $Context $user
      $productId = $Matches[1]
      $product = $script:Data.products | Where-Object { $_.id -eq $productId -and $_.branchId -eq $branch.id } | Select-Object -First 1
      if ($null -eq $product) { Throw-ApiError 404 "Product not found." }
      $script:Data.products = @($script:Data.products | Where-Object { $_.id -ne $productId })
      Save-Data
      Send-Json $Context 200 @{ ok = $true }
      return
    }
    if ($path -eq "/api/customers" -and $method -eq "POST") {
      $user = Require-User $Context
      $branch = Require-Branch $Context $user
      $body = Read-JsonBody $Context
      $name = Get-RequiredText $body.name "Customer name" 2 80
      $customer = @{
        id = New-Id; branchId = $branch.id; name = $name; contact = ([string]$body.contact).Trim()
        visits = 0; spent = 0; initials = (($name -split "\s+" | Select-Object -First 2 | ForEach-Object { $_.Substring(0, 1) }) -join "").ToUpperInvariant()
      }
      $script:Data.customers = @($script:Data.customers) + @($customer)
      Save-Data
      Send-Json $Context 201 @{ customer = $customer }
      return
    }
    if ($path -eq "/api/expenses" -and $method -eq "POST") {
      $user = Require-Manager $Context
      $branch = Require-Branch $Context $user
      $body = Read-JsonBody $Context
      $expense = @{
        id = New-Id; branchId = $branch.id; name = Get-RequiredText $body.name "Description" 2 120
        category = Get-RequiredText $body.category "Category" 2 40
        amount = Get-RequiredInteger $body.amount "Amount" 1
        date = [DateTimeOffset]::Now.ToString("o")
      }
      $script:Data.expenses = @($script:Data.expenses) + @($expense)
      Save-Data
      Send-Json $Context 201 @{ expense = $expense }
      return
    }
    if ($path -eq "/api/sales" -and $method -eq "POST") {
      $user = Require-User $Context
      $branch = Require-Branch $Context $user
      $body = Read-JsonBody $Context
      $requested = @{}
      foreach ($line in @($body.items)) {
        $id = [string]$line.id
        $quantity = Get-RequiredInteger $line.quantity "Quantity" 1
        if ($requested.ContainsKey($id)) { $requested[$id] += $quantity } else { $requested[$id] = $quantity }
      }
      if ($requested.Count -eq 0) { Throw-ApiError 400 "Add at least one product to the sale." }
      $saleLines = @()
      $total = 0
      $totalItems = 0
      foreach ($id in $requested.Keys) {
        $product = $script:Data.products | Where-Object { $_.id -eq $id -and $_.branchId -eq $branch.id } | Select-Object -First 1
        if ($null -eq $product) { Throw-ApiError 404 "A product in this sale was not found." }
        if ($product.stock -lt $requested[$id]) { Throw-ApiError 409 "Not enough stock for $($product.name)." }
        $lineTotal = [int]$product.price * [int]$requested[$id]
        $total += $lineTotal
        $totalItems += [int]$requested[$id]
        $saleLines += @{ productId = $product.id; name = $product.name; quantity = $requested[$id]; unitPrice = $product.price; lineTotal = $lineTotal }
      }
      $customer = $null
      if ([string]$body.customerId) {
        $customer = $script:Data.customers | Where-Object { $_.id -eq [string]$body.customerId -and $_.branchId -eq $branch.id } | Select-Object -First 1
        if ($null -eq $customer) { Throw-ApiError 404 "Customer not found." }
      }
      foreach ($line in $saleLines) {
        $product = $script:Data.products | Where-Object { $_.id -eq $line.productId -and $_.branchId -eq $branch.id } | Select-Object -First 1
        $product.stock = [int]$product.stock - [int]$line.quantity
      }
      if ($customer) {
        $customer.visits = [int]$customer.visits + 1
        $customer.spent = [int]$customer.spent + $total
      }
      $sale = @{
        id = New-Id; branchId = $branch.id; date = [DateTimeOffset]::Now.ToString("o"); total = $total
        items = $totalItems
        lines = $saleLines; customerId = if ($customer) { $customer.id } else { "" }
        customerName = if ($customer) { $customer.name } else { "Walk-in customer" }
        cashierId = $user.id; cashierName = $user.name
      }
      $script:Data.sales = @($script:Data.sales) + @($sale)
      Save-Data
      Send-Json $Context 201 @{ sale = $sale }
      return
    }
    Throw-ApiError 404 "API route not found."
  } catch {
    $status = 500
    $message = "The request could not be completed."
    if ($_.Exception.Data.Contains("HttpStatus")) {
      $status = [int]$_.Exception.Data["HttpStatus"]
      $message = $_.Exception.Message
    } else {
      Write-Host "Request failed: $($_.Exception.Message)" -ForegroundColor Red
    }
    try { Send-Json $Context $status @{ error = $message } } catch { Write-Host "Could not send request error: $($_.Exception.Message)" -ForegroundColor Red }
  } finally {
    try { $Context.Response.Close() } catch {}
  }
}

Initialize-Data
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($script:ListenUrl)
try {
  $listener.Start()
  Write-Host "DukaCare is listening at $($script:ListenUrl)" -ForegroundColor Green
  if ($script:DatabaseMode -eq "postgres") {
    Write-Host "Business data is stored in Cloud SQL PostgreSQL." -ForegroundColor Yellow
  } else {
    Write-Host "Data is stored in data\dukacare.json. Press Ctrl+C to stop the server." -ForegroundColor Yellow
  }
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    Invoke-Request $context
    if ($script:PersistenceFailed) { throw "Cloud SQL persistence failed; the service is restarting to restore stored state." }
  }
} finally {
  if ($listener.IsListening) { $listener.Stop() }
  $listener.Close()
}
