let currentUser = null;
let products = [];
let customers = [];
let expenses = [];
let sales = [];
let staff = [];
let branches = [];
let currentBranch = null;
let ordersToday = 0;
let cart = [];
let activePage = "dashboard";
let activeCategory = "All items";
let selectedCustomer = "";
const pageContent = document.getElementById("page-content");
const modalLayer = document.getElementById("modal-layer");
const formatMoney = (amount) => `TZS ${Number(amount || 0).toLocaleString("en-TZ")}`;
const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const today = new Date();
document.getElementById("today-label").textContent = today.toLocaleDateString("en-TZ", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

async function api(path, options = {}) {
  const headers = { "X-DukaCare-Request": "1", ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(path, { credentials: "same-origin", ...options, headers });
  let result;
  try { result = await response.json(); } catch { result = {}; }
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}
function toast(message) {
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  document.getElementById("toast-region").append(node);
  window.setTimeout(() => node.remove(), 3500);
}
function showAuth(mode, message = "") {
  document.body.classList.add("auth-mode");
  pageContent.classList.add("auth-screen");
  const setup = mode === "setup";
  pageContent.innerHTML = `<div class="auth-card-wrap"><a class="brand auth-brand" href="#"><span class="brand-mark"><svg viewBox="0 0 24 24"><path d="M12 3.5v17M3.5 12h17"/></svg></span><span class="brand-copy"><strong>duka<span>care</span></strong><small>PHARMACY PORTAL</small></span></a><section class="auth-card"><span class="eyebrow">${setup ? "FIRST-TIME SETUP" : "WELCOME BACK"}</span><h1>${setup ? "Create manager account" : "Sign in to DukaCare"}</h1><p>${setup ? "Set up the owner account to get your pharmacy started." : "Use your staff username and password to continue."}</p>${message ? `<div class="auth-message" role="alert">${safe(message)}</div>` : ""}<form id="auth-form" data-mode="${setup ? "setup" : "login"}">${setup ? field("Full name", "name", "Your name") : ""}${field("Username", "username", "Enter your username", "text", true, 'autocomplete="username" minlength="3" maxlength="30"')}${field("Password", "password", "At least 12 characters", "password", true, `autocomplete="${setup ? "new-password" : "current-password"}" ${setup ? 'minlength="12"' : ""}`)}<button class="button button-primary auth-submit" type="submit">${setup ? "Create manager account" : "Sign in"}</button></form><p class="auth-footnote">${setup ? "The first account is the manager. Only the manager can register staff." : "Ask your manager to create an account if you have not registered yet."}</p></section><small class="auth-security-note">Local pharmacy portal · Do not expose this server to the internet.</small></div>`;
}
function showBranchSetup(message = "") {
  document.body.classList.add("auth-mode");
  pageContent.classList.add("auth-screen");
  pageContent.innerHTML = `<div class="auth-card-wrap"><a class="brand auth-brand" href="#"><span class="brand-mark"><svg viewBox="0 0 24 24"><path d="M12 3.5v17M3.5 12h17"/></svg></span><span class="brand-copy"><strong>duka<span>care</span></strong><small>PHARMACY PORTAL</small></span></a><section class="auth-card"><span class="eyebrow">BRANCH SETUP</span><h1>Create your first branch</h1><p>Create a branch to hold its products, sales, customers, and staff. You can add more branches later.</p>${message ? `<div class="auth-message" role="alert">${safe(message)}</div>` : ""}<form id="branch-setup-form">${field("Branch name", "name", "e.g. Masaki Pharmacy", "text", true, 'maxlength="80"')}${field("Location (optional)", "location", "Area or address", "text", false, 'maxlength="120"')}<button class="button button-primary auth-submit" type="submit">Create branch</button></form><p class="auth-footnote">Your existing stock will be assigned to this first branch.</p></section><small class="auth-security-note">Local pharmacy portal · Branch data stays on this computer.</small></div>`;
}
async function loadData() {
  const data = await api("/api/data");
  products = data.products || [];
  customers = data.customers || [];
  expenses = data.expenses || [];
  sales = data.sales || [];
  staff = data.staff || [];
  branches = data.branches || [];
  currentBranch = data.currentBranch || null;
  ordersToday = isManager() ? todaySales().length : Number(data.ordersToday || 0);
}
function renderBranchSelector() {
  const branchSelect = document.getElementById("branch-select");
  branchSelect.innerHTML = branches.map((branch) => `<option value="${safe(branch.id)}">${safe(branch.name)}</option>`).join("");
  branchSelect.value = currentBranch?.id || "";
  branchSelect.disabled = currentUser?.role !== "manager" || branches.length < 2;
  document.querySelector(".breadcrumb > span").textContent = currentBranch?.name || "Pharmacy";
}
async function startPortal(user) {
  currentUser = user;
  await loadData();
  if (isManager() && branches.length === 0) { showBranchSetup(); return; }
  document.body.classList.remove("auth-mode");
  pageContent.classList.remove("auth-screen");
  document.querySelectorAll(".nav-item[data-page='expenses'], .nav-item[data-page='reports'], .nav-item[data-page='team'], .nav-item[data-page='branches']").forEach((item) => { item.hidden = user.role !== "manager"; });
  document.querySelector(".profile-copy strong").textContent = user.name;
  document.querySelector(".profile-copy small").textContent = user.role === "manager" ? "Store manager" : "Staff member";
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  document.querySelector(".profile-button .avatar").textContent = initials;
  document.querySelector(".top-avatar").textContent = initials;
  renderBranchSelector();
  setPage("dashboard");
}
async function initializePortal() {
  document.body.classList.add("auth-mode");
  pageContent.classList.add("auth-screen");
  try {
    const status = await api("/api/status");
    if (status.setupRequired) { showAuth("setup"); return; }
    if (status.user) { await startPortal(status.user); return; }
    showAuth("login");
  } catch (error) {
    showAuth("offline", "Cannot reach the local portal server. Start server.ps1, then refresh this page.");
  }
}
function isManager() { return currentUser?.role === "manager"; }
function setPage(page) {
  if (!currentUser) return;
  if ((page === "reports" || page === "expenses" || page === "team" || page === "branches") && !isManager()) {
    toast("This section is for the manager only.");
    page = "dashboard";
  }
  activePage = page;
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
  document.getElementById("breadcrumb-current").textContent = ({ dashboard: "Overview", sales: "Point of sale", inventory: "Inventory", customers: "Customers", expenses: "Expenses", team: "Team", branches: "Branches", reports: "Reports" })[page];
  document.getElementById("sidebar").classList.remove("open");
  render();
}
function heading(kicker, title, subtitle, action = "") {
  return `<div class="page-heading"><div><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${action}</div></div>`;
}
function statCard(label, value, note, trend, tone, path) {
  const trendClass = trend.startsWith("+") ? "trend-up" : trend.startsWith("-") ? "trend-down" : "";
  return `<article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon ${tone}">${icon(path)}</span></div><div class="stat-value">${value}</div><div class="stat-foot"><span class="${trendClass}">${trend}</span><span>${note}</span></div></article>`;
}
function productThumb(product, mini = false) {
  return `<span class="${mini ? "mini-thumb" : "medicine-thumb"} ${safe(product.tone || "thumb-blue")}">${safe(product.icon || "💊")}</span>`;
}
function localDateKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function todaySales() { return sales.filter((sale) => localDateKey(sale.date) === localDateKey(today)); }
function greetingForHour(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
function dashboardPage() {
  const lowStock = products.filter((product) => product.stock <= 10);
  const alerts = lowStock.slice(0, 3);
  const alertRows = alerts.map((product) => `<div class="alert-row">${productThumb(product)}<div class="alert-copy"><strong>${safe(product.name)}</strong><small>${safe(product.sku)} · ${product.stock} units left</small></div><span class="stock-pill ${product.stock <= 5 ? "critical" : ""}">${product.stock <= 5 ? "Restock now" : "Low stock"}</span></div>`).join("");
  const quickActions = `<div class="quick-actions"><button class="quick-action" data-go="sales"><span class="stat-icon green">${icon('<path d="M4 5h2l2.1 10.1a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 1.9-1.4L21 9H7"/>')}</span><span><strong>New sale</strong><small>Start a transaction</small></span></button><button class="quick-action" data-go="inventory"><span class="stat-icon orange">${icon('<path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9L12 3Z"/>')}</span><span><strong>Check inventory</strong><small>Review stock levels</small></span></button><button class="quick-action" data-go="customers"><span class="stat-icon blue">${icon('<circle cx="9" cy="8" r="3.5"/><path d="M3 20v-1.5a6 6 0 0 1 12 0V20"/>')}</span><span><strong>Add customer</strong><small>Save a customer record</small></span></button>${isManager() ? `<button class="quick-action" data-go="expenses"><span class="stat-icon purple">${icon('<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M16 14h5M3 9h18"/>')}</span><span><strong>Record expense</strong><small>Track business costs</small></span></button>` : ""}</div>`;
  const title = `${greetingForHour(new Date().getHours())}, ${safe(currentUser.name.split(/\s+/)[0])}`;
  if (!isManager()) {
    return `${heading("PHARMACY WORKSPACE", title, "Start a sale, review stock, or find a customer.", `<button class="button button-primary" data-go="sales">${icon('<path d="M12 5v14m-7-7h14"/>')}New sale</button>`)}
      <div class="stats-grid">${statCard("Orders today", String(ordersToday), "completed sales", "Today", "green", '<path d="M5 4h14l1 16H4L5 4Z"/>')}${statCard("Products", String(products.length), "in the catalogue", "Stock", "blue", '<path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9L12 3Z"/>')}${statCard("Low stock", String(lowStock.length), "items to flag", "Review", "orange", '<path d="M12 3 2.8 20h18.4L12 3ZM12 9v4m0 3h.01"/>')}${statCard("Customers", String(customers.length), "saved records", "Directory", "purple", '<circle cx="9" cy="8" r="3.5"/><path d="M3 20v-1.5a6 6 0 0 1 12 0V20"/>')}</div>
      <div class="dashboard-grid"><section class="panel"><div class="panel-title">Quick actions</div><div class="panel-subtitle">Common tasks for your shift</div>${quickActions}</section><section class="panel alert-panel"><div class="panel-title">Stock alerts</div><div class="panel-subtitle">Products running low</div>${alertRows || `<div class="empty-state">No low-stock products.</div>`}</section></div>`;
  }
  const salesToday = todaySales();
  const incomeToday = salesToday.reduce((sum, sale) => sum + Number(sale.total), 0);
  return `${heading(`TODAY, ${today.toLocaleDateString("en-TZ", { day: "numeric", month: "long" }).toUpperCase()}`, title, "Business overview based on recorded transactions.", `<button class="button" data-action="export">${icon('<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/>')}Export</button><button class="button button-primary" data-go="sales">${icon('<path d="M12 5v14m-7-7h14"/>')}New sale</button>`)}
    <div class="stats-grid">
      ${statCard("Income today", formatMoney(incomeToday), "from completed sales", "Today", "green", '<path d="M4 17 9 12l3 3 7-8"/>')}
      ${statCard("Orders today", String(salesToday.length), "completed sales", "Today", "blue", '<path d="M5 4h14l1 16H4L5 4Z"/>')}
      ${statCard("Inventory value", formatMoney(products.reduce((sum, product) => sum + product.stock * product.price, 0)), "current retail value", "Stock", "orange", '<path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9L12 3Z"/>')}
      ${statCard("Low stock items", String(lowStock.length), "need your attention", lowStock.length ? "Review" : "Clear", "purple", '<path d="M12 3 2.8 20h18.4L12 3ZM12 9v4m0 3h.01"/>')}
    </div>
    <div class="dashboard-grid"><section class="panel"><div class="panel-header"><div><div class="panel-title">Today's income</div><div class="panel-subtitle">Recorded sales · ${salesToday.length} transactions</div></div><button class="text-link" data-go="reports">View reports</button></div><div class="income-highlight">${formatMoney(incomeToday)}</div>${quickActions}</section>
      <section class="panel alert-panel"><div class="panel-header alert-header"><div><div class="panel-title">Stock alerts <span class="nav-badge">${lowStock.length}</span></div><div class="panel-subtitle">Products running low</div></div><button class="text-link" data-go="inventory">View all</button></div>${alertRows || `<div class="empty-state">No low-stock products.</div>`}</section></div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Recent sales</div><div class="panel-subtitle">Latest completed transactions</div></div><button class="button" data-go="reports">Income &amp; expenses</button></div><div class="table-wrap"><table><thead><tr><th>Sale</th><th>Time</th><th>Items</th><th>Cashier</th><th>Total</th></tr></thead><tbody>${sales.slice(-5).reverse().map((sale) => `<tr><td class="subtle">#${safe(sale.id.slice(0, 8))}</td><td>${new Date(sale.date).toLocaleString("en-TZ")}</td><td>${sale.items}</td><td>${safe(sale.cashierName)}</td><td><strong>${formatMoney(sale.total)}</strong></td></tr>`).join("") || `<tr><td colspan="5" class="subtle">No sales recorded yet.</td></tr>`}</tbody></table></div></section>`;
}
function productStatus(product) {
  if (product.stock <= 5) return '<span class="status status-expiring">Restock now</span>';
  if (product.stock <= 10) return '<span class="status status-low">Low stock</span>';
  return '<span class="status status-ok">In stock</span>';
}
function inventoryTable(items) {
  return `<table><thead><tr><th>Product</th><th>Category</th><th>SKU</th><th>Stock</th><th>Price</th><th>Expiry</th><th>Status</th>${isManager() ? "<th>Actions</th>" : ""}</tr></thead><tbody>${items.map((product) => `<tr><td><span class="product-name">${productThumb(product, true)}${safe(product.name)}</span></td><td>${safe(product.category)}</td><td class="subtle">${safe(product.sku)}</td><td>${product.stock} units</td><td>${formatMoney(product.price)}</td><td>${safe(product.expiry)}</td><td>${productStatus(product)}</td>${isManager() ? `<td><button class="row-action" data-stock-id="${safe(product.id)}" aria-label="Update ${safe(product.name)}" title="Update product">···</button><button class="row-action row-action-delete" data-delete-product="${safe(product.id)}" aria-label="Delete ${safe(product.name)}" title="Delete product">${icon('<path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6"/>')}</button></td>` : ""}</tr>`).join("") || `<tr><td colspan="8" class="subtle">No products found.</td></tr>`}</tbody></table>`;
}
function inventoryPage() {
  const lowCount = products.filter((product) => product.stock <= 10).length;
  return `${heading("STOCK & PRODUCTS", "Inventory", "Track products, quantities, prices, and expiry months.", isManager() ? `<button class="button" data-action="export">${icon('<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/>')}Export</button><button class="button button-primary" data-action="add-product">${icon('<path d="M12 5v14m-7-7h14"/>')}Add product</button>` : "")}
    <div class="stats-grid">${statCard("Products", String(products.length), "in catalogue", "Current", "green", '<path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9L12 3Z"/>')}${statCard("Low stock", String(lowCount), "need restocking", "Review", "orange", '<path d="M12 3 2.8 20h18.4L12 3Z"/>')}${statCard("Inventory value", formatMoney(products.reduce((sum, product) => sum + product.stock * product.price, 0)), "current retail value", "Stock", "blue", '<path d="M4 7h16M4 12h16M4 17h16"/>')}${statCard("Expiry dates", "Tracked", "by product month", "Review", "purple", '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>')}</div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">All products</div><div class="panel-subtitle">${products.length} items in the catalogue</div></div><div class="table-tools"><label class="search-box">${icon('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>')}<input id="inventory-search" placeholder="Search products..." aria-label="Search products"></label><select class="select-small" id="stock-filter"><option value="all">All stock</option><option value="low">Low stock</option><option value="available">In stock</option></select></div></div><div class="table-wrap">${inventoryTable(products)}</div></section>`;
}
function cartMarkup() {
  const subtotal = cart.reduce((sum, line) => sum + line.price * line.quantity, 0);
  return `<section class="panel cart-panel"><div class="cart-header"><span class="cart-title">Current order</span><span class="cart-count">${cart.reduce((sum, line) => sum + line.quantity, 0)} items</span></div><div class="cart-customer"><label class="field-label" for="customer-select">Customer (optional)</label><select class="input-control" id="customer-select"><option value="" ${selectedCustomer ? "" : "selected"}>Walk-in customer</option>${customers.map((customer) => `<option value="${safe(customer.id)}" ${selectedCustomer === customer.id ? "selected" : ""}>${safe(customer.name)}</option>`).join("")}</select></div><div class="cart-items">${cart.length ? cart.map((line) => `<div class="cart-line">${productThumb(line, true)}<div class="cart-line-info"><strong>${safe(line.name)}</strong><small>${formatMoney(line.price)} each</small></div><div class="qty-control"><button data-qty="${safe(line.id)}" data-change="-1" aria-label="Decrease quantity">−</button><span>${line.quantity}</span><button data-qty="${safe(line.id)}" data-change="1" aria-label="Increase quantity">+</button></div></div>`).join("") : `<div class="empty-cart"><div><div class="empty-cart-icon">🛍️</div>Your order is empty.<br>Add products to get started.</div></div>`}</div><div class="cart-summary"><div class="summary-row"><span>Subtotal</span><span>${formatMoney(subtotal)}</span></div><div class="summary-row"><span>Tax</span><span>Not calculated</span></div><div class="summary-row total"><span>Total due</span><span>${formatMoney(subtotal)}</span></div><button class="button button-primary checkout-button" data-action="checkout" ${cart.length ? "" : "disabled"}>Complete sale <span>·</span> ${formatMoney(subtotal)}</button></div></section>`;
}
function salesPage() {
  const categories = ["All items", ...new Set(products.map((product) => product.category))];
  const query = document.getElementById("pos-search")?.value.toLowerCase() || "";
  const shown = products.filter((product) => (activeCategory === "All items" || product.category === activeCategory) && `${product.name} ${product.sku}`.toLowerCase().includes(query));
  return `${heading("CHECKOUT", "Point of sale", "Tap a product to add it to the current order.", `<span class="subtle" style="font-size:10px">Cashier: <strong style="color:#56635b">${safe(currentUser.name)}</strong></span>`)}
    <div class="sales-layout"><section class="panel product-browser"><div class="panel-header"><div><div class="panel-title">Products</div><div class="panel-subtitle">Choose items for this sale</div></div></div><div class="pos-toolbar"><label class="search-box">${icon('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>')}<input id="pos-search" placeholder="Search by name or SKU..." aria-label="Search products" value="${safe(query)}"></label></div><div class="category-tabs">${categories.map((category) => `<button class="category-chip ${activeCategory === category ? "selected" : ""}" data-category="${safe(category)}">${safe(category)}</button>`).join("")}</div><div class="product-grid">${shown.map((product) => `<button class="product-card" data-add-cart="${safe(product.id)}" ${product.stock === 0 ? "disabled" : ""}>${productThumb(product)}<strong>${safe(product.name)}</strong><small>${safe(product.sku)} · ${product.stock} in stock</small><span class="product-card-bottom"><b>${formatMoney(product.price)}</b><span>+ Add</span></span></button>`).join("") || `<p class="subtle">No products found.</p>`}</div></section>${cartMarkup()}</div>`;
}
function customersPage() {
  const customerRows = customers.map((customer, index) => `<tr><td><span class="product-name"><span class="avatar ${["avatar-green", "avatar-blue", "avatar-orange", "avatar-purple"][index % 4]}">${safe(customer.initials)}</span>${safe(customer.name)}</span></td><td>${safe(customer.contact || "Not provided")}</td><td>${customer.visits} visits</td><td>${formatMoney(customer.spent)}</td></tr>`).join("");
  return `${heading("RELATIONSHIPS", "Customers", "Maintain a simple record of customer contacts.", `<button class="button button-primary" data-action="add-customer">${icon('<path d="M12 5v14m-7-7h14"/>')}Add customer</button>`)}
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Customer directory</div><div class="panel-subtitle">${customers.length} saved records</div></div><div class="table-tools"><label class="search-box">${icon('<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>')}<input id="customer-search" placeholder="Search customers..." aria-label="Search customers"></label></div></div><div class="table-wrap"><table><thead><tr><th>Customer</th><th>Contact</th><th>Visits</th><th>Total spent</th></tr></thead><tbody id="customer-rows">${customerRows || `<tr><td colspan="4" class="subtle">No customers yet.</td></tr>`}</tbody></table></div></section>`;
}
function expensesPage() {
  const total = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  return `${heading("FINANCE", "Expenses", "Record and review business costs.", `<button class="button" data-action="export">${icon('<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/>')}Export</button><button class="button button-primary" data-action="add-expense">${icon('<path d="M12 5v14m-7-7h14"/>')}Add expense</button>`)}
    <div class="stats-grid">${statCard("Expenses recorded", String(expenses.length), "saved entries", "Current", "green", '<rect x="3" y="5" width="18" height="15" rx="2"/>')}${statCard("Total expenses", formatMoney(total), "all recorded", "TZS", "orange", '<path d="M12 2v20m5-15H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>')}${statCard("Average expense", formatMoney(expenses.length ? Math.round(total / expenses.length) : 0), "per entry", "Average", "blue", '<path d="M4 17 9 12l3 3 7-8"/>')}${statCard("Record keeping", "Active", "manager account", "Secure", "purple", '<path d="M12 3 3 7v5c0 5 4 8 9 9 5-1 9-4 9-9V7l-9-4Z"/>')}</div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Recorded expenses</div><div class="panel-subtitle">Full list visible to the manager</div></div></div><div class="table-wrap"><table><thead><tr><th>Description</th><th>Category</th><th>Date</th><th>Amount</th></tr></thead><tbody>${expenses.slice().reverse().map((expense) => `<tr><td>${safe(expense.name)}</td><td>${safe(expense.category)}</td><td>${new Date(expense.date).toLocaleString("en-TZ")}</td><td><strong>${formatMoney(expense.amount)}</strong></td></tr>`).join("") || `<tr><td colspan="4" class="subtle">No expenses recorded yet.</td></tr>`}</tbody></table></div></section>`;
}
function teamPage() {
  return `${heading("YOUR PEOPLE", "Team", "Register workers and assign them to a branch.", `<button class="button" data-go="branches">${icon('<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>')}Manage branches</button><button class="button button-primary" data-action="invite-staff">${icon('<path d="M12 5v14m-7-7h14"/>')}Register worker</button>`)}
    <div class="stats-grid">${statCard("Team accounts", String(staff.length), "manager and workers", "Active", "green", '<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1"/>')}${statCard("Workers", String(staff.filter((user) => user.role === "worker").length), "registered by manager", "Accounts", "blue", '<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1"/>')}</div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Staff accounts</div><div class="panel-subtitle">Workers can access only their assigned branch</div></div></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Branch</th><th>Account created</th></tr></thead><tbody>${staff.map((user) => `<tr><td>${safe(user.name)}</td><td>${safe(user.username)}</td><td><span class="status ${user.role === "manager" ? "status-ok" : "status-low"}">${user.role === "manager" ? "Manager" : "Worker"}</span></td><td>${safe(branches.find((branch) => branch.id === user.branchId)?.name || "Not assigned")}</td><td>${new Date(user.createdAt).toLocaleDateString("en-TZ")}</td></tr>`).join("")}</tbody></table></div></section>`;
}
function branchesPage() {
  return `${heading("BRANCH MANAGEMENT", "Branches", "Create branches and switch the manager's workspace.", `<button class="button button-primary" data-action="add-branch">${icon('<path d="M12 5v14m-7-7h14"/>')}Create branch</button>`)}
    <div class="stats-grid">${statCard("Branches", String(branches.length), "in this pharmacy", "Current", "green", '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>')}${statCard("Current branch", safe(currentBranch?.name || "None"), "manager workspace", "Selected", "blue", '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/>')}</div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Branch directory</div><div class="panel-subtitle">Switch branches with the selector in the sidebar.</div></div></div><div class="table-wrap"><table><thead><tr><th>Branch</th><th>Location</th><th>Workers</th><th>Created</th></tr></thead><tbody>${branches.map((branch) => `<tr><td><span class="product-name">${safe(branch.name)}${branch.id === currentBranch?.id ? '<span class="stock-pill">Current</span>' : ""}</span></td><td>${safe(branch.location || "Not specified")}</td><td>${staff.filter((user) => user.role === "worker" && user.branchId === branch.id).length}</td><td>${new Date(branch.createdAt).toLocaleDateString("en-TZ")}</td></tr>`).join("")}</tbody></table></div></section>`;
}
function reportsPage() {
  const income = sales.reduce((sum, sale) => sum + Number(sale.total), 0);
  const outgoings = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const net = income - outgoings;
  const dayKeys = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    return { key: localDateKey(date), label: date.toLocaleDateString("en-TZ", { weekday: "short" }) };
  });
  const daily = dayKeys.map((day) => ({
    ...day,
    income: sales.filter((sale) => localDateKey(sale.date) === day.key).reduce((sum, sale) => sum + Number(sale.total), 0),
    expense: expenses.filter((expense) => localDateKey(expense.date) === day.key).reduce((sum, expense) => sum + Number(expense.amount), 0)
  }));
  const max = Math.max(1, ...daily.flatMap((day) => [day.income, day.expense]));
  const chart = daily.map((day) => `<div class="report-bar-group"><div class="report-bar income-bar" title="Income: ${formatMoney(day.income)}" style="height:${Math.max(3, day.income / max * 100)}%"></div><div class="report-bar expense-bar" title="Expenses: ${formatMoney(day.expense)}" style="height:${Math.max(3, day.expense / max * 100)}%"></div><div class="report-bar-label">${day.label}</div></div>`).join("");
  return `${heading("FINANCIAL SUMMARY", "Income & expenses", "Recorded totals. Net cash movement is not profit or tax advice.", `<button class="button" data-action="export">${icon('<path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/>')}Export report</button>`)}
    <div class="stats-grid">${statCard("Income", formatMoney(income), "completed sales", "Recorded", "green", '<path d="M4 17 9 12l3 3 7-8"/>')}${statCard("Expenses", formatMoney(outgoings), "recorded costs", "Recorded", "orange", '<path d="M12 2v20m5-15H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>')}${statCard("Net cash movement", formatMoney(net), "income minus expenses", "Before other costs", "blue", '<path d="M4 17 9 12l3 3 7-8"/>')}${statCard("Transactions", String(sales.length), "completed sales", "All time", "purple", '<path d="M5 4h14l1 16H4L5 4Z"/>')}</div>
    <div class="dashboard-grid"><section class="panel"><div class="panel-header"><div><div class="panel-title">Income &amp; expenses by day</div><div class="panel-subtitle">Last seven days · TZS</div></div><div class="chart-legend"><span class="legend-dot"></span>Income <span class="legend-dot expense-dot"></span>Expenses</div></div><div class="report-bars">${chart}</div></section>
    <section class="panel"><div class="panel-title">Top-selling products</div><div class="panel-subtitle">From completed transactions</div>${topProductsMarkup()}</section></div>
    <section class="panel table-panel"><div class="panel-header"><div><div class="panel-title">Recent transactions</div><div class="panel-subtitle">Sales recorded at this pharmacy</div></div></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Customer</th><th>Cashier</th><th>Items</th><th>Income</th></tr></thead><tbody>${sales.slice().reverse().slice(0, 20).map((sale) => `<tr><td>${new Date(sale.date).toLocaleString("en-TZ")}</td><td>${safe(sale.customerName)}</td><td>${safe(sale.cashierName)}</td><td>${sale.items}</td><td><strong>${formatMoney(sale.total)}</strong></td></tr>`).join("") || `<tr><td colspan="5" class="subtle">No sales have been recorded yet.</td></tr>`}</tbody></table></div></section>`;
}
function topProductsMarkup() {
  const totals = {};
  sales.forEach((sale) => (sale.lines || []).forEach((line) => {
    if (!totals[line.productId]) totals[line.productId] = { name: line.name, quantity: 0, income: 0 };
    totals[line.productId].quantity += Number(line.quantity);
    totals[line.productId].income += Number(line.lineTotal);
  }));
  const top = Object.values(totals).sort((a, b) => b.quantity - a.quantity).slice(0, 4);
  return top.map((item) => `<div class="alert-row"><span class="medicine-thumb thumb-blue">💊</span><div class="alert-copy"><strong>${safe(item.name)}</strong><small>${item.quantity} units sold</small></div><strong style="font-size:10px">${formatMoney(item.income)}</strong></div>`).join("") || `<div class="empty-state">Completed sales will appear here.</div>`;
}
function render() {
  if (!currentUser) return;
  const pages = { dashboard: dashboardPage, sales: salesPage, inventory: inventoryPage, customers: customersPage, expenses: expensesPage, team: teamPage, branches: branchesPage, reports: reportsPage };
  pageContent.innerHTML = (pages[activePage] || dashboardPage)();
  const badge = document.querySelector('[data-page="inventory"] .nav-badge');
  if (badge) {
    const count = products.filter((product) => product.stock <= 10).length;
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }
}
function addToCart(id) {
  const product = products.find((item) => item.id === id);
  if (!product || product.stock <= 0) return toast("This product is out of stock.");
  const line = cart.find((item) => item.id === product.id);
  if (line && line.quantity >= product.stock) return toast("You cannot add more than the available stock.");
  if (line) line.quantity += 1;
  else cart.push({ ...product, quantity: 1 });
  render();
}
function changeQuantity(id, amount) {
  const line = cart.find((item) => item.id === id);
  const product = products.find((item) => item.id === id);
  if (!line || !product) return;
  line.quantity += Number(amount);
  if (line.quantity <= 0) cart = cart.filter((item) => item.id !== id);
  if (line.quantity > product.stock) { line.quantity = product.stock; toast("Quantity adjusted to available stock."); }
  render();
}
function field(label, name, placeholder, type = "text", required = true, extra = "") {
  const input = `<input class="input-control" id="field-${name}" name="${name}" type="${type}" placeholder="${placeholder}" ${required ? "required" : ""} ${extra}>`;
  if (type !== "password") return `<div class="form-group"><label class="field-label" for="field-${name}">${label}</label>${input}</div>`;
  return `<div class="form-group"><label class="field-label" for="field-${name}">${label}</label><div class="password-input-wrap">${input}<button class="password-toggle" type="button" data-password-toggle aria-label="Show password" aria-pressed="false" aria-controls="field-${name}" title="Show password"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div>`;
}
function openModal(title, subtitle, fields, onSubmit, submitLabel = "Save") {
  modalLayer.hidden = false;
  modalLayer.innerHTML = `<form class="modal" id="active-form"><div class="modal-heading"><div><h2>${title}</h2><p>${subtitle}</p></div><button class="modal-close" type="button" data-close-modal aria-label="Close">×</button></div>${fields}<div class="modal-actions"><button class="button" type="button" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${submitLabel}</button></div></form>`;
  modalLayer.querySelector("#active-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form).entries()));
      closeModal();
    } catch (error) {
      toast(error.message);
      submit.disabled = false;
    }
  });
  modalLayer.querySelector(".modal-close").focus();
}
function closeModal() {
  modalLayer.hidden = true;
  modalLayer.innerHTML = "";
}
function openProductModal(existing = null) {
  const product = existing || {};
  const categories = ["Pain relief", "Vitamins", "Antibiotics", "First aid", "Allergy", "Other"];
  const fields = `${field("Product name", "name", "e.g. Paracetamol 500mg", "text", true, `value="${safe(product.name || "")}" maxlength="100"`)}<div class="form-group"><label class="field-label" for="field-category">Category</label><select class="input-control" id="field-category" name="category">${categories.map((category) => `<option ${product.category === category ? "selected" : ""}>${category}</option>`).join("")}</select></div><div class="content-grid" style="gap:9px">${field("Unit price (TZS)", "price", "2500", "number", true, `min="1" step="1" value="${product.price || ""}"`)}${field("Stock quantity", "stock", "0", "number", true, `min="0" step="1" value="${product.stock ?? ""}"`)}</div>${field("SKU / product code", "sku", "e.g. MED-100", "text", true, `value="${safe(product.sku || "")}" maxlength="40"`)}${field("Expiry month", "expiry", "", "month", true, `value="${safe(product.expiry || "")}"`)}`;
  openModal(existing ? "Update product" : "Add a product", "Save the current stock, price, and expiry month.", fields, async (data) => {
    if (existing) {
      await api(`/api/products/${encodeURIComponent(existing.id)}`, { method: "PUT", body: JSON.stringify({ name: data.name, category: data.category, sku: data.sku, price: Number(data.price), stock: Number(data.stock), expiry: data.expiry }) });
    } else {
      await api("/api/products", { method: "POST", body: JSON.stringify({ name: data.name, category: data.category, sku: data.sku, price: Number(data.price), stock: Number(data.stock), expiry: data.expiry }) });
    }
    await loadData(); render(); toast(existing ? "Product updated." : "Product added.");
  }, existing ? "Update product" : "Add product");
}
async function deleteProduct(id) {
  const product = products.find((item) => item.id === id);
  if (!isManager() || !product) return;
  if (!window.confirm(`Delete ${product.name} from this branch? Recorded sales will be kept.`)) return;
  try {
    await api(`/api/products/${encodeURIComponent(id)}`, { method: "DELETE" });
    cart = cart.filter((item) => item.id !== id);
    await loadData();
    render();
    toast("Product deleted from this branch.");
  } catch (error) {
    toast(error.message);
  }
}
function openCustomerModal() {
  openModal("Add a customer", "Save their contact details for future visits.", `${field("Full name", "name", "Customer name", "text", true, 'maxlength="80"')}${field("Phone number", "contact", "+255 7xx xxx xxx", "tel", false, 'maxlength="40"')}`, async (data) => {
    await api("/api/customers", { method: "POST", body: JSON.stringify(data) });
    await loadData(); render(); toast("Customer added.");
  }, "Add customer");
}
function openExpenseModal() {
  const categories = ["Inventory", "Utilities", "Operations", "Rent", "Staff", "Other"];
  const fields = `${field("Description", "name", "e.g. Monthly electricity bill", "text", true, 'maxlength="120"')}<div class="form-group"><label class="field-label" for="field-category">Category</label><select class="input-control" name="category" id="field-category">${categories.map((category) => `<option>${category}</option>`).join("")}</select></div>${field("Amount (TZS)", "amount", "0", "number", true, 'min="1" step="1"')}`;
  openModal("Record an expense", "Add a cost to the manager's financial records.", fields, async (data) => {
    await api("/api/expenses", { method: "POST", body: JSON.stringify({ ...data, amount: Number(data.amount) }) });
    await loadData(); render(); toast("Expense recorded.");
  }, "Save expense");
}
function openWorkerModal() {
  if (!branches.length) return toast("Create a branch before registering workers.");
  const branchOptions = branches.map((branch) => `<option value="${safe(branch.id)}" ${branch.id === currentBranch?.id ? "selected" : ""}>${safe(branch.name)}</option>`).join("");
  const fields = `<div class="form-group"><label class="field-label" for="field-branchId">Assigned branch</label><select class="input-control" id="field-branchId" name="branchId" required>${branchOptions}</select></div>${field("Worker's full name", "name", "Full name", "text", true, 'maxlength="80"')}${field("Username", "username", "3–30 letters or numbers", "text", true, 'minlength="3" maxlength="30"')}${field("Temporary password", "password", "At least 12 characters", "password", true, 'minlength="12" maxlength="200" autocomplete="new-password"')}`;
  openModal("Register a worker", "Choose which branch this staff member is allowed to access.", fields, async (data) => {
    await api("/api/users", { method: "POST", body: JSON.stringify(data) });
    await loadData(); render(); toast("Worker account created.");
  }, "Register worker");
}
function openBranchModal() {
  const fields = `${field("Branch name", "name", "e.g. Arusha Branch", "text", true, 'maxlength="80"')}${field("Location (optional)", "location", "Area or address", "text", false, 'maxlength="120"')}`;
  openModal("Create a branch", "A new isolated workspace will be created for this branch.", fields, async (data) => {
    const result = await api("/api/branches", { method: "POST", body: JSON.stringify(data) });
    await loadData();
    await switchBranch(result.branch.id, false);
    renderBranchSelector();
    setPage("branches");
    toast("Branch created.");
  }, "Create branch");
}
async function switchBranch(branchId, notify = true) {
  if (!isManager() || !branchId || branchId === currentBranch?.id) return;
  try {
    const result = await api("/api/branches/select", { method: "POST", body: JSON.stringify({ branchId }) });
    currentBranch = result.branch;
    cart = [];
    selectedCustomer = "";
    await loadData();
    renderBranchSelector();
    setPage("dashboard");
    if (notify) toast(`Switched to ${currentBranch.name}.`);
  } catch (error) {
    toast(error.message);
    document.getElementById("branch-select").value = currentBranch?.id || "";
  }
}
async function checkout() {
  if (!cart.length) return;
  try {
    const result = await api("/api/sales", {
      method: "POST",
      body: JSON.stringify({ items: cart.map((line) => ({ id: line.id, quantity: line.quantity })), customerId: selectedCustomer })
    });
    cart = []; selectedCustomer = "";
    await loadData(); render(); toast(`Sale completed — ${formatMoney(result.sale.total)}.`);
  } catch (error) { toast(error.message); }
}
function exportCsv() {
  let rows;
  if (activePage === "expenses") rows = [["Description", "Category", "Date", "Amount TZS"], ...expenses.map((expense) => [expense.name, expense.category, expense.date, expense.amount])];
  else if (activePage === "customers") rows = [["Name", "Contact", "Visits", "Spent TZS"], ...customers.map((customer) => [customer.name, customer.contact, customer.visits, customer.spent])];
  else if (activePage === "reports" || activePage === "dashboard") rows = [["Sale date", "Customer", "Cashier", "Items", "Income TZS"], ...sales.map((sale) => [sale.date, sale.customerName, sale.cashierName, sale.items, sale.total])];
  else rows = [["Product", "Category", "SKU", "Stock", "Unit price TZS", "Expiry"], ...products.map((product) => [product.name, product.category, product.sku, product.stock, product.price, product.expiry])];
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `dukacare-${activePage}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function signOut() {
  try { await api("/api/logout", { method: "POST" }); } catch (error) { toast(error.message); }
  currentUser = null; products = []; customers = []; expenses = []; sales = []; staff = []; cart = [];
  document.body.classList.add("auth-mode");
  pageContent.classList.add("auth-screen");
  showAuth("login");
}
document.addEventListener("submit", async (event) => {
  if (event.target.id === "branch-setup-form") {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await api("/api/branches", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form).entries())) });
      await startPortal(currentUser);
      toast("First branch created. Your existing stock is assigned to it.");
    } catch (error) {
      showBranchSetup(error.message);
    }
    return;
  }
  if (event.target.id !== "auth-form") return;
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const values = Object.fromEntries(new FormData(form).entries());
    const path = form.dataset.mode === "setup" ? "/api/setup" : "/api/login";
    const result = await api(path, { method: "POST", body: JSON.stringify(values) });
    await startPortal(result.user);
  } catch (error) {
    showAuth(form.dataset.mode, error.message);
  }
});
document.addEventListener("click", (event) => {
  const passwordToggle = event.target.closest("[data-password-toggle]");
  if (passwordToggle) {
    const input = document.getElementById(passwordToggle.getAttribute("aria-controls"));
    if (!input) return;
    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    passwordToggle.setAttribute("aria-pressed", String(showPassword));
    passwordToggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    passwordToggle.title = showPassword ? "Hide password" : "Show password";
    passwordToggle.innerHTML = showPassword
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.1 3.8M6.2 6.2C3.5 8.1 2 12 2 12s3.6 7 10 7a10 10 0 0 0 3-.5"/></svg>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`;
    return;
  }
  const nav = event.target.closest("[data-page]");
  if (nav) { event.preventDefault(); setPage(nav.dataset.page); return; }
  const go = event.target.closest("[data-go]");
  if (go) { setPage(go.dataset.go); return; }
  const add = event.target.closest("[data-add-cart]");
  if (add) { addToCart(add.dataset.addCart); return; }
  const quantity = event.target.closest("[data-qty]");
  if (quantity) { changeQuantity(quantity.dataset.qty, quantity.dataset.change); return; }
  const category = event.target.closest("[data-category]");
  if (category) { activeCategory = category.dataset.category; render(); return; }
  const stock = event.target.closest("[data-stock-id]");
  if (stock) { openProductModal(products.find((product) => product.id === stock.dataset.stockId)); return; }
  if (event.target.closest("[data-close-modal]")) { closeModal(); return; }
  const deleteButton = event.target.closest("[data-delete-product]");
  if (deleteButton) { deleteProduct(deleteButton.dataset.deleteProduct); return; }
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "checkout") checkout();
  else if (action === "add-product") openProductModal();
  else if (action === "add-stock" && isManager() && products.length) openProductModal(products.find((product) => product.stock <= 10) || products[0]);
  else if (action === "add-customer") openCustomerModal();
  else if (action === "add-expense" && isManager()) openExpenseModal();
  else if (action === "invite-staff" && isManager()) openWorkerModal();
  else if (action === "add-branch" && isManager()) openBranchModal();
  else if (action === "export" && isManager()) exportCsv();
  else if (action === "logout") signOut();
});
document.addEventListener("input", (event) => {
  if (event.target.id === "inventory-search") {
    const term = event.target.value.toLowerCase();
    const filtered = products.filter((product) => `${product.name} ${product.sku} ${product.category}`.toLowerCase().includes(term));
    const table = pageContent.querySelector(".table-wrap");
    if (table) table.innerHTML = inventoryTable(filtered);
  }
  if (event.target.id === "pos-search") {
    const cursor = event.target.selectionStart;
    render(); const input = document.getElementById("pos-search"); input?.focus(); input?.setSelectionRange(cursor, cursor);
  }
  if (event.target.id === "customer-search") {
    const term = event.target.value.toLowerCase();
    const filtered = customers.filter((customer) => `${customer.name} ${customer.contact}`.toLowerCase().includes(term));
    const tbody = document.getElementById("customer-rows");
    if (tbody) tbody.innerHTML = filtered.map((customer, index) => `<tr><td><span class="product-name"><span class="avatar ${["avatar-green", "avatar-blue", "avatar-orange", "avatar-purple"][index % 4]}">${safe(customer.initials)}</span>${safe(customer.name)}</span></td><td>${safe(customer.contact || "Not provided")}</td><td>${customer.visits} visits</td><td>${formatMoney(customer.spent)}</td></tr>`).join("") || `<tr><td colspan="4" class="subtle">No customers found.</td></tr>`;
  }
});
document.addEventListener("change", (event) => {
  if (event.target.id === "branch-select") switchBranch(event.target.value);
  if (event.target.id === "customer-select") selectedCustomer = event.target.value;
  if (event.target.id === "stock-filter") {
    const filtered = products.filter((product) => event.target.value === "all" || (event.target.value === "low" ? product.stock <= 10 : product.stock > 10));
    const table = pageContent.querySelector(".table-wrap");
    if (table) table.innerHTML = inventoryTable(filtered);
  }
});
document.getElementById("mobile-menu").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
document.getElementById("notification-button").addEventListener("click", () => toast(`${products.filter((product) => product.stock <= 10).length} products need a stock check.`));
document.getElementById("help-button").addEventListener("click", () => toast("Help centre coming soon."));
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setPage("sales"); document.getElementById("pos-search")?.focus(); }
  if (event.key === "Escape" && !modalLayer.hidden) closeModal();
});
document.getElementById("logout-button").addEventListener("click", signOut);
initializePortal();
