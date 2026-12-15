# DukaCare

A local pharmacy sales portal for a medicine shop in Tanzania. Prices are recorded in whole Tanzanian shillings (TZS).

## Start the portal

1. Open PowerShell in this folder.
2. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1`.
3. Open `http://127.0.0.1:8765` in your browser.
4. On first launch, create the manager account, then create the first branch.
5. From **Branches**, the manager can create additional branch workspaces and switch between them.
6. From **Team**, register workers and choose the branch each worker is allowed to access.

The portal needs the PowerShell server; opening `index.html` directly will not enable login or data storage.

## Roles

- **Manager:** registers workers, manages branches, and manages products, expenses, team accounts, and financial reports. Choose a branch in the sidebar to switch workspaces. Products can be updated or removed from the selected branch's inventory.
- **Worker:** can make sales, check inventory, and manage customer records for the assigned branch only. Financial reports and expenses are manager-only.

Products, sales, customers, and expenses belong to a branch. Sales are priced and stock-checked by the server before checkout. Income reports show the currently selected branch; net cash movement is income minus recorded expenses and is not profit or tax advice.

## Local data and security

The server binds only to `127.0.0.1`. Business records are stored in `data\dukacare.json`; passwords are salted and hashed, and login sessions are held by the running server. The data file is not encrypted, and sessions end when the server stops. Back up the data file securely.

This Windows-only local prototype is not configured for internet hosting, multiple computers, production backups, or verified Tanzanian tax/pharmacy integrations. Do not expose it to a network or use it as a substitute for required dispensing and record-keeping processes. Confirm local requirements before live business use.
