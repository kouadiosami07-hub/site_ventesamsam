import { supabase, isSupabaseConfigured } from "./supabase-client.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const FCFA = new Intl.NumberFormat("fr-FR");
const formatMoney = (value) => `${FCFA.format(Number(value) || 0)} FCFA`;
const PLACEHOLDER_DISHES = [
  { id: "demo-1", name: "Kedjenou de poulet", description: "Poulet mijoté à l’étouffée, tomates et légumes frais.", price_fcfa: 3500, available: true, category: "Nos classiques", emoji: "🍗" },
  { id: "demo-2", name: "Attiéké poisson braisé", description: "Poisson braisé, attiéké frais et petits légumes.", price_fcfa: 4000, available: true, category: "Nos classiques", emoji: "🐟" },
  { id: "demo-3", name: "Riz sauce graine", description: "Une sauce graine généreuse, mijotée comme à la maison.", price_fcfa: 3000, available: true, category: "Plats du jour", emoji: "🍚" },
  { id: "demo-4", name: "Alloco doré", description: "Bananes plantain mûres, frites à point et dorées.", price_fcfa: 1500, available: true, category: "Accompagnements", emoji: "🍌" },
];
const STATUS_LABELS = { recue: "Reçue", en_preparation: "En préparation", livree: "Livrée", annulee: "Annulée" };
let dishes = [];
let cart = loadCart();
let categories = [];
let settings = { shop_name: "Chez vous", whatsapp_number: "", delivery_fee_fcfa: 0, pickup_enabled: true, delivery_enabled: true, max_displayed_dishes: 100 };
let currentUser = null;
let currentProfile = null;
let selectedCategory = "all";
let showingAll = false;
let toastTimer;

function loadCart() {
  try { const value = JSON.parse(localStorage.getItem("chezvous-cart") || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function saveCart() {
  localStorage.setItem("chezvous-cart", JSON.stringify(cart));
  renderCart();
}
function showToast(message) {
  const toast = $("#toast"); toast.textContent = message; toast.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("chezvous-theme", theme);
  $("#theme-toggle").textContent = theme === "dark" ? "☼" : "◐";
  $("#theme-toggle").setAttribute("aria-label", theme === "dark" ? "Activer le mode clair" : "Activer le mode sombre");
}
function openDialog(dialog) { if (!dialog.open) dialog.showModal(); }
function closeDialog(dialog) { if (dialog.open) dialog.close(); }
function safeText(value, fallback = "") { return typeof value === "string" && value.trim() ? value.trim() : fallback; }
function addMediaImage(parent, url, alt) {
  if (!url || !/^https:\/\//i.test(url)) return false;
  const img = document.createElement("img"); img.src = url; img.alt = alt; img.loading = "lazy";
  img.onerror = () => { img.remove(); const placeholder = document.createElement("div"); placeholder.className = "dish-placeholder"; placeholder.textContent = "🍲"; parent.append(placeholder); };
  parent.append(img); return true;
}

function renderCategories() {
  const holder = $("#categories"); holder.replaceChildren();
  const all = document.createElement("button"); all.className = `category-chip${selectedCategory === "all" ? " active" : ""}`; all.dataset.category = "all"; all.textContent = "Tout voir"; holder.append(all);
  for (const category of categories) {
    const button = document.createElement("button"); button.className = `category-chip${String(category.id) === selectedCategory ? " active" : ""}`;
    button.dataset.category = category.id; button.textContent = category.name; holder.append(button);
  }
}
function filteredDishes() {
  const query = $("#dish-search").value.trim().toLocaleLowerCase("fr");
  const maxDishes = Math.max(1, Number(settings.max_displayed_dishes) || 100);
  return dishes.slice(0, maxDishes).filter(dish => {
    const categoryMatch = selectedCategory === "all" || String(dish.category_id || dish.category) === selectedCategory;
    const text = `${dish.name || ""} ${dish.description || ""}`.toLocaleLowerCase("fr");
    return categoryMatch && (!query || text.includes(query));
  });
}
function dishCard(dish, reviewSummary = { avg: 0, count: 0, comments: [] }) {
  const card = document.createElement("article"); card.className = "dish-card";
  const photo = document.createElement("div"); photo.className = "dish-photo";
  if (!addMediaImage(photo, dish.photo_url, dish.name)) { const placeholder = document.createElement("div"); placeholder.className = "dish-placeholder"; placeholder.textContent = dish.emoji || "🍲"; photo.append(placeholder); }
  const badge = document.createElement("span"); badge.className = `availability-badge${dish.available ? "" : " unavailable"}`; badge.textContent = dish.available ? "DISPONIBLE" : "INDISPONIBLE"; photo.append(badge);
  const info = document.createElement("div"); info.className = "dish-info";
  const meta = document.createElement("div"); meta.className = "dish-meta";
  const name = document.createElement("h3"); name.textContent = dish.name;
  const rating = document.createElement("span"); rating.className = "dish-rating"; rating.textContent = reviewSummary.count ? `★ ${reviewSummary.avg.toFixed(1)} · ${reviewSummary.count}` : "☆ Nouveau";
  meta.append(name, rating);
  const description = document.createElement("p"); description.className = "dish-description"; description.textContent = safeText(dish.description, "Préparé avec soin et servi bien chaud.");
  const bottom = document.createElement("div"); bottom.className = "dish-bottom";
  const price = document.createElement("span"); price.className = "dish-price"; price.textContent = formatMoney(dish.price_fcfa);
  const add = document.createElement("button"); add.className = "add-button"; add.type = "button"; add.textContent = "+"; add.dataset.addDish = dish.id; add.disabled = !dish.available || dish.stock === 0;
  add.setAttribute("aria-label", `Ajouter ${dish.name} au panier`);
  bottom.append(price, add); info.append(meta, description, bottom);
  if (reviewSummary.comments.length) {
    const review = document.createElement("div"); review.className = "review-teaser"; review.textContent = `“${reviewSummary.comments[0]}”`; info.append(review);
  }
  card.append(photo, info); return card;
}
function renderDishes() {
  const holder = $("#dish-list"); holder.replaceChildren();
  const list = filteredDishes();
  const visible = showingAll ? list : list.slice(0, 8);
  if (!list.length) {
    const empty = document.createElement("div"); empty.className = "empty-state"; empty.textContent = "Aucun plat ne correspond à ta recherche."; holder.append(empty);
  } else {
    for (const dish of visible) holder.append(dishCard(dish, dish.reviewSummary));
  }
  $("#menu-count").textContent = `${list.length} ${list.length === 1 ? "plat" : "plats"} au menu`;
  $("#show-more").hidden = list.length <= 8;
  $("#show-more").textContent = showingAll ? "Réduire le menu ↑" : "Voir tous les plats →";
}
function addToCart(dishId) {
  const dish = dishes.find(item => String(item.id) === String(dishId));
  if (!dish || !dish.available || dish.stock === 0) return;
  const line = cart.find(item => String(item.id) === String(dish.id));
  const next = (line?.quantity || 0) + 1;
  if (dish.stock != null && next > dish.stock) return showToast("La quantité disponible a été atteinte.");
  if (line) line.quantity = next;
  else cart.push({ id: dish.id, name: dish.name, price_fcfa: Number(dish.price_fcfa), photo_url: dish.photo_url || "", emoji: dish.emoji || "🍲", quantity: 1 });
  saveCart(); showToast(`${dish.name} ajouté au panier.`);
}
function updateQuantity(id, amount) {
  const line = cart.find(item => String(item.id) === String(id));
  if (!line) return;
  const dish = dishes.find(item => String(item.id) === String(id));
  const quantity = line.quantity + amount;
  if (quantity < 1) cart = cart.filter(item => String(item.id) !== String(id));
  else if (dish?.stock != null && quantity > dish.stock) return showToast("La quantité disponible a été atteinte.");
  else line.quantity = quantity;
  saveCart();
}
function renderCart() {
  const holder = $("#cart-lines"); holder.replaceChildren();
  const count = cart.reduce((total, item) => total + item.quantity, 0);
  const subtotal = cart.reduce((total, item) => total + item.quantity * Number(item.price_fcfa), 0);
  $("#cart-count").textContent = count; $("#drawer-count").textContent = `(${count})`;
  $("#cart-subtotal").textContent = formatMoney(subtotal);
  $("#cart-delivery").textContent = settings.delivery_fee_fcfa ? formatMoney(settings.delivery_fee_fcfa) : "Offerte";
  $("#cart-total").textContent = formatMoney(subtotal + Number(settings.delivery_fee_fcfa || 0));
  $("#checkout-total").textContent = formatMoney(subtotal + Number(settings.delivery_fee_fcfa || 0));
  if (!cart.length) { const empty = document.createElement("div"); empty.className = "cart-empty"; empty.textContent = "Ton panier attend ses premières saveurs. 🍲"; holder.append(empty); return; }
  for (const item of cart) {
    const row = document.createElement("article"); row.className = "cart-line";
    const thumb = document.createElement("div"); thumb.className = "cart-thumb";
    if (!addMediaImage(thumb, item.photo_url, "")) thumb.textContent = item.emoji || "🍲";
    const detail = document.createElement("div"); const title = document.createElement("h3"); title.textContent = item.name;
    const price = document.createElement("small"); price.textContent = formatMoney(item.price_fcfa);
    const controls = document.createElement("div"); controls.className = "quantity-control";
    const minus = document.createElement("button"); minus.type = "button"; minus.dataset.quantity = "-1"; minus.dataset.id = item.id; minus.textContent = "−"; minus.setAttribute("aria-label", "Retirer une unité");
    const qty = document.createElement("span"); qty.textContent = item.quantity;
    const plus = document.createElement("button"); plus.type = "button"; plus.dataset.quantity = "1"; plus.dataset.id = item.id; plus.textContent = "+"; plus.setAttribute("aria-label", "Ajouter une unité");
    controls.append(minus, qty, plus); detail.append(title, price, controls);
    const end = document.createElement("div"); end.className = "cart-line-end"; const lineTotal = document.createElement("b"); lineTotal.textContent = formatMoney(item.quantity * item.price_fcfa);
    const remove = document.createElement("button"); remove.className = "remove-line"; remove.dataset.remove = item.id; remove.textContent = "Retirer";
    end.append(lineTotal, remove); row.append(thumb, detail, end); holder.append(row);
  }
}
function drawer(open) {
  $("#cart-drawer").classList.toggle("open", open);
  $("#cart-drawer").setAttribute("aria-hidden", String(!open));
  document.body.classList.toggle("no-scroll", open);
}
function normalizePhone(phone) { return String(phone || "").replace(/\D/g, ""); }
function whatsappUrl(message = "Bonjour, j’aimerais avoir des renseignements sur vos plats.") {
  const phone = normalizePhone(settings.whatsapp_number);
  return phone ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : "";
}
function refreshWhatsApp() {
  const url = whatsappUrl();
  for (const link of [$("#whatsapp-link"), $("#chat-link")]) {
    if (url) { link.href = url; link.target = "_blank"; link.rel = "noopener noreferrer"; }
    else { link.href = "#"; link.removeAttribute("target"); }
  }
}

async function loadStore() {
  $("#year").textContent = new Date().getFullYear();
  if (!isSupabaseConfigured) {
    dishes = PLACEHOLDER_DISHES; categories = [...new Set(dishes.map(d => d.category))].map((name, i) => ({ id: name, name, sort_order: i }));
    settings = { ...settings, delivery_fee_fcfa: 0 };
    $("#opening-hours").textContent = "Consultez nos réseaux sociaux pour les horaires.";
    $("#delivery-zones").textContent = "Renseignez-vous sur votre quartier par WhatsApp.";
    $("#announcement").textContent = "Mode aperçu — ajoute l’URL Supabase et la clé anon dans js/config.js pour activer la boutique.";
    updateDishReviews([]); renderCategories(); renderDishes(); refreshWhatsApp(); return;
  }
  const [settingsRes, catsRes, dishesRes, reviewsRes, promosRes, proverbsRes, cultureRes] = await Promise.all([
    supabase.from("parametres").select("*").eq("id", true).maybeSingle(),
    supabase.from("categories").select("id,name,sort_order").eq("active", true).order("sort_order"),
    supabase.from("plats").select("id,category_id,name,description,photo_url,price_fcfa,available,stock,display_order").order("display_order").limit(1000),
    supabase.from("avis").select("plat_id,rating,comment,created_at").order("created_at", { ascending: false }).limit(2000),
    supabase.from("promotions").select("id,title,description,media_type,media_url,discount_percent,starts_at,ends_at").eq("active", true).lte("starts_at", new Date().toISOString()).order("starts_at", { ascending: false }),
    supabase.from("proverbes").select("id,text,attribution,created_at").eq("active", true).order("created_at"),
    supabase.from("culture_generale").select("title,body").eq("active", true),
  ]);
  if (settingsRes.error) console.warn("Paramètres indisponibles:", settingsRes.error.message);
  if (settingsRes.data) settings = { ...settings, ...settingsRes.data };
  categories = catsRes.data || [];
  dishes = dishesRes.data || [];
  const currentDishIds = new Set(dishes.map(dish => String(dish.id)));
  cart = cart.filter(item => currentDishIds.has(String(item.id)));
  saveCart();
  updateDishReviews(reviewsRes.data || []);
  if (catsRes.error || dishesRes.error) {
    showToast("Le menu n’est pas encore accessible. Vérifie que le SQL Supabase est installé.");
    console.error(catsRes.error || dishesRes.error);
  }
  renderCategories(); renderDishes(); renderPromotions(promosRes.data || []);
  renderDailyContent(proverbsRes.data || [], cultureRes.data || []);
  renderInfo();
  refreshWhatsApp(); renderCart();
}
function updateDishReviews(reviews) {
  const byDish = new Map();
  for (const review of reviews) {
    const entry = byDish.get(String(review.plat_id)) || { ratings: [], comments: [] };
    entry.ratings.push(Number(review.rating));
    if (review.comment?.trim() && entry.comments.length < 2) entry.comments.push(review.comment.trim());
    byDish.set(String(review.plat_id), entry);
  }
  for (const dish of dishes) {
    const entry = byDish.get(String(dish.id));
    const ratings = entry?.ratings || [];
    dish.reviewSummary = { count: ratings.length, avg: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0, comments: entry?.comments || [] };
  }
}
function renderDailyContent(proverbs, facts) {
  if (proverbs.length) {
    const day = Math.floor(Date.now() / 86400000);
    const item = proverbs[day % proverbs.length];
    $("#proverb-text").textContent = item.text; $("#proverb-by").textContent = item.attribution ? `— ${item.attribution}` : "— Proverbe du jour";
  }
  if (facts.length) {
    const day = Math.floor(Date.now() / 86400000); const item = facts[day % facts.length];
    $("#culture-title").textContent = item.title; $("#culture-body").textContent = item.body;
  }
}
function renderPromotions(promotions) {
  const holder = $("#promotion-list"); holder.replaceChildren();
  const active = promotions.filter(p => !p.ends_at || new Date(p.ends_at).getTime() >= Date.now());
  if (!active.length) {
    const placeholder = document.createElement("article"); placeholder.className = "promo-placeholder";
    const mark = document.createElement("span"); mark.textContent = "✦";
    const title = document.createElement("h3"); title.textContent = "Les surprises arrivent.";
    const copy = document.createElement("p"); copy.textContent = "Retrouve ici nos promotions et nouveautés.";
    placeholder.append(mark, title, copy); holder.append(placeholder); return;
  }
  for (const promotion of active) {
    const card = document.createElement("article"); card.className = "promo-card";
    if (promotion.media_url && /^https:\/\//i.test(promotion.media_url)) {
      if (promotion.media_type === "video") {
        const video = document.createElement("video"); video.src = promotion.media_url; video.controls = true; video.preload = "none"; video.playsInline = true; card.append(video);
      } else addMediaImage(card, promotion.media_url, promotion.title);
    }
    const copy = document.createElement("div"); copy.className = "promo-copy";
    const title = document.createElement("h3"); title.textContent = promotion.title;
    const description = document.createElement("p"); description.textContent = promotion.description;
    copy.append(title, description); card.append(copy);
    if (promotion.discount_percent) { const tag = document.createElement("span"); tag.className = "discount-tag"; tag.textContent = `−${promotion.discount_percent}%`; card.append(tag); }
    holder.append(card);
  }
}
function renderInfo() {
  $("#about-text").textContent = safeText(settings.about_text, "Nous croyons aux plats qui réconfortent, aux ingrédients frais et aux repas qui se partagent. Chaque jour, notre cuisine prépare avec soin des recettes généreuses pour vous faire plaisir.");
  const hours = settings.opening_hours || {};
  const hoursHolder = $("#opening-hours"); hoursHolder.replaceChildren();
  const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const hourEntries = Array.isArray(hours) ? hours.map((entry, i) => [entry.day || days[i] || "", entry.hours || entry]) : Object.entries(hours);
  if (!hourEntries.length) { hoursHolder.textContent = "Les horaires seront bientôt affichés."; }
  else for (const [day, value] of hourEntries) { const row = document.createElement("div"); row.className = "hours-row"; row.textContent = `${day} — ${typeof value === "string" ? value : value?.closed ? "Fermé" : [value?.open, value?.close].filter(Boolean).join(" – ") || "À confirmer"}`; hoursHolder.append(row); }
  const zonesHolder = $("#delivery-zones"); zonesHolder.replaceChildren();
  const zones = Array.isArray(settings.delivery_zones) ? settings.delivery_zones : [];
  zonesHolder.textContent = zones.length ? zones.map(zone => typeof zone === "string" ? zone : zone.name || "").filter(Boolean).join(" · ") : "Les zones de livraison seront bientôt affichées.";
}

function setAuthMode(mode) {
  $$(".auth-tab").forEach(button => button.classList.toggle("active", button.dataset.authMode === mode));
  $$(".signup-only").forEach(field => { field.hidden = mode !== "signup"; });
  const nameInput = $("#auth-form").elements.full_name; nameInput.required = mode === "signup";
  $("#auth-form").elements.password.autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("#auth-submit").innerHTML = mode === "signup" ? "Créer mon compte <span>→</span>" : "Me connecter <span>→</span>";
  $("#auth-error").textContent = "";
}
function updateAccount() {
  const out = $("#account-signed-out"), inside = $("#account-signed-in");
  out.hidden = Boolean(currentUser); inside.hidden = !currentUser;
  if (currentUser) {
    $("#account-name").textContent = currentProfile?.full_name || currentUser.user_metadata?.full_name || "Mon compte";
    $("#account-email").textContent = currentUser.email || "";
    $("#checkout-login-hint").textContent = "Ta commande sera enregistrée dans ton historique.";
    $("#checkout-form").elements.customer_name.value ||= currentProfile?.full_name || currentUser.user_metadata?.full_name || "";
    $("#checkout-form").elements.customer_phone.value ||= currentProfile?.phone || "";
    loadOrderHistory();
  } else {
    $("#checkout-login-hint").textContent = "Connecte-toi pour passer ta commande et retrouver son suivi.";
    $("#order-history").innerHTML = '<p class="empty-state">Connecte-toi pour voir tes commandes.</p>';
  }
}
async function loadProfile(user) {
  currentUser = user;
  currentProfile = null;
  if (user && supabase) {
    const { data } = await supabase.from("profiles").select("full_name,phone").eq("id", user.id).maybeSingle();
    currentProfile = data;
  }
  updateAccount();
}
async function loadOrderHistory() {
  if (!supabase || !currentUser) return;
  const holder = $("#order-history"); holder.textContent = "Chargement…";
  const { data, error } = await supabase.from("commandes").select("id,status,payment_method,payment_status,total_fcfa,created_at,scheduled_at,fulfillment,lignes_commande(plat_id,plat_name,quantity,unit_price_fcfa)").eq("user_id", currentUser.id).order("created_at", { ascending: false }).limit(30);
  if (error) { holder.textContent = "Impossible de charger l’historique pour le moment."; return; }
  holder.replaceChildren();
  if (!data?.length) { const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "Pas encore de commande. Ton prochain repas t’attend !"; holder.append(empty); return; }
  for (const order of data) {
    const card = document.createElement("article"); card.className = "order-card";
    const top = document.createElement("div"); top.className = "order-card-top";
    const date = document.createElement("span"); date.textContent = new Date(order.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
    const status = document.createElement("span"); status.className = "order-status"; status.textContent = STATUS_LABELS[order.status] || order.status;
    top.append(date, status);
    const lines = document.createElement("div"); lines.className = "order-lines";
    lines.textContent = (order.lignes_commande || []).map(line => `${line.quantity} × ${line.plat_name}`).join(" · ");
    const bottom = document.createElement("div"); bottom.className = "order-card-bottom";
    const total = document.createElement("b"); total.textContent = formatMoney(order.total_fcfa);
    const actions = document.createElement("div"); actions.className = "order-actions";
    const ageMs = Date.now() - new Date(order.created_at).getTime();
    if (order.status === "recue" && ageMs <= 60 * 60 * 1000) {
      const cancel = document.createElement("button"); cancel.className = "cancel-order"; cancel.type = "button"; cancel.textContent = "Annuler"; cancel.dataset.cancelOrder = order.id; actions.append(cancel);
    }
    if (order.status === "livree") {
      for (const line of order.lignes_commande || []) if (line.plat_id) {
        const review = document.createElement("button"); review.className = "review-order"; review.type = "button"; review.textContent = `Noter ${line.plat_name}`;
        review.dataset.reviewOrder = order.id; review.dataset.reviewDish = line.plat_id; review.dataset.reviewName = line.plat_name; actions.append(review);
      }
    }
    bottom.append(total, actions); card.append(top, lines, bottom); holder.append(card);
  }
  const nextExpiry = data
    .filter(order => order.status === "recue")
    .map(order => new Date(order.created_at).getTime() + 60 * 60 * 1000)
    .filter(expiry => expiry > Date.now())
    .sort((a, b) => a - b)[0];
  if (nextExpiry) {
    clearTimeout(window.orderCancelExpiryTimer);
    window.orderCancelExpiryTimer = setTimeout(loadOrderHistory, nextExpiry - Date.now() + 200);
  }
}
function setCheckoutControls() {
  const form = $("#checkout-form");
  const fulfillment = form.elements.fulfillment.value;
  const payment = form.elements.payment_method.value;
  const addr = form.elements.delivery_address;
  $(".address-field").hidden = fulfillment !== "livraison";
  addr.required = fulfillment === "livraison";
  $(".payment-reference").hidden = payment === "livraison";
  form.elements.payment_reference.required = payment !== "livraison";
  const deliveryEnabled = settings.delivery_enabled !== false;
  const pickupEnabled = settings.pickup_enabled !== false;
  const options = [...form.elements.fulfillment.options];
  options.find(option => option.value === "livraison").disabled = !deliveryEnabled;
  options.find(option => option.value === "retrait").disabled = !pickupEnabled;
  if (!deliveryEnabled && fulfillment === "livraison" && pickupEnabled) form.elements.fulfillment.value = "retrait";
  if (!pickupEnabled && fulfillment === "retrait" && deliveryEnabled) form.elements.fulfillment.value = "livraison";
}
function openCheckout() {
  if (!cart.length) return showToast("Ajoute d’abord un plat à ton panier.");
  if (!currentUser) {
    drawer(false); openDialog($("#account-dialog")); showToast("Connecte-toi pour enregistrer ta commande.");
    return;
  }
  const minDate = new Date(Date.now() + 15 * 60 * 1000);
  const dateInput = $("#checkout-form").elements.scheduled_at;
  dateInput.min = minDate.toISOString().slice(0, 16);
  dateInput.max = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 16);
  const future = new Date(Date.now() + 60 * 60 * 1000);
  dateInput.value = future.toISOString().slice(0, 16);
  setCheckoutControls(); drawer(false); openDialog($("#checkout-dialog"));
}
async function submitOrder(event) {
  event.preventDefault();
  const errorHolder = $("#checkout-error"); errorHolder.textContent = "";
  if (!supabase || !currentUser) return errorHolder.textContent = "Connecte-toi et configure Supabase pour commander.";
  if (!cart.length) return errorHolder.textContent = "Ton panier est vide.";
  const form = event.currentTarget;
  const fd = new FormData(form);
  const scheduledAt = new Date(String(fd.get("scheduled_at")));
  if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() - 2 * 60 * 1000) return errorHolder.textContent = "Choisis une date future valide.";
  const payload = {
    p_customer_name: String(fd.get("customer_name")).trim(),
    p_customer_phone: String(fd.get("customer_phone")).trim(),
    p_fulfillment: String(fd.get("fulfillment")),
    p_delivery_address: String(fd.get("delivery_address") || "").trim(),
    p_scheduled_at: scheduledAt.toISOString(),
    p_payment_method: String(fd.get("payment_method")),
    p_payment_reference: String(fd.get("payment_reference") || "").trim() || null,
    p_notes: String(fd.get("notes") || "").trim(),
    p_items: cart.map(item => ({ plat_id: item.id, quantity: item.quantity })),
  };
  const button = form.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = "Envoi en cours…";
  const { data: orderId, error } = await supabase.rpc("creer_commande", payload);
  button.disabled = false; button.innerHTML = 'Confirmer ma commande <span>→</span>';
  if (error) { errorHolder.textContent = error.message.includes("disponible") || error.message.includes("Stock") ? error.message : "La commande n’a pas abouti. Vérifie le panier ou réessaie."; console.error(error); return; }
  cart = []; saveCart(); closeDialog($("#checkout-dialog")); showToast("Commande envoyée. Merci et bon appétit !");
  await loadOrderHistory();
  const orderMessage = `Bonjour ! Une commande vient d’être passée. Référence : ${orderId}`;
  const url = whatsappUrl(orderMessage);
  if (url) window.open(url, "_blank", "noopener,noreferrer");
}
async function cancelOrder(orderId) {
  if (!supabase || !currentUser) return;
  const button = $(`[data-cancel-order="${CSS.escape(orderId)}"]`); if (button) { button.disabled = true; button.textContent = "Annulation…"; }
  const { error } = await supabase.rpc("annuler_commande", { p_order_id: orderId });
  if (error) { showToast(error.message.includes("dépassé") ? "Le délai d’annulation est dépassé." : "Cette commande ne peut plus être annulée."); }
  else { showToast("La commande a été annulée."); const url = whatsappUrl(`Bonjour, ma commande ${orderId} vient d’être annulée.`); if (url) window.open(url, "_blank", "noopener,noreferrer"); }
  await loadOrderHistory();
}
function openReview(orderId, dishId, dishName) {
  const form = $("#review-form"); form.elements.plat_id.value = dishId; form.elements.commande_id.value = orderId;
  $("#review-dish-name").textContent = dishName; $("#review-error").textContent = ""; openDialog($("#review-dialog"));
}
async function submitReview(event) {
  event.preventDefault();
  const errorHolder = $("#review-error"); errorHolder.textContent = "";
  if (!supabase || !currentUser) return errorHolder.textContent = "Connecte-toi avant d’envoyer ton avis.";
  const fd = new FormData(event.currentTarget);
  const { error } = await supabase.from("avis").insert({
    user_id: currentUser.id, plat_id: fd.get("plat_id"), commande_id: fd.get("commande_id"),
    rating: Number(fd.get("rating")), comment: String(fd.get("comment") || "").trim(),
  });
  if (error) { errorHolder.textContent = error.code === "23505" ? "Tu as déjà noté ce plat pour cette commande." : "Impossible d’envoyer cet avis. Vérifie que la commande est livrée."; return; }
  closeDialog($("#review-dialog")); showToast("Merci pour ton avis !");
  const { data } = await supabase.from("avis").select("plat_id,rating,comment,created_at").order("created_at", { ascending: false }).limit(2000);
  updateDishReviews(data || []); renderDishes();
}

async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget, fd = new FormData(form), mode = $(".auth-tab.active")?.dataset.authMode || "login";
  const errorHolder = $("#auth-error"); errorHolder.textContent = "";
  if (!supabase) { errorHolder.textContent = "Ajoute la configuration Supabase dans js/config.js avant de te connecter."; return; }
  const email = String(fd.get("email")).trim();
  const password = String(fd.get("password"));
  const result = mode === "signup"
    ? await supabase.auth.signUp({ email, password, options: { data: { full_name: String(fd.get("full_name")).trim() } } })
    : await supabase.auth.signInWithPassword({ email, password });
  if (result.error) { errorHolder.textContent = mode === "signup" ? "Création impossible. Vérifie l’adresse e-mail et le mot de passe (8 caractères minimum)." : "Email ou mot de passe incorrect."; return; }
  if (mode === "signup" && !result.data.session) {
    errorHolder.textContent = "Compte créé. Confirme ton adresse e-mail depuis le message reçu, puis connecte-toi.";
    setAuthMode("login"); return;
  }
  await loadProfile(result.data.user); closeDialog($("#account-dialog")); showToast(mode === "signup" ? "Ton compte est prêt !" : "Heureux de te revoir !");
}
async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) return showToast("La déconnexion n’a pas abouti.");
  currentUser = null; currentProfile = null; updateAccount(); showToast("Tu es déconnecté.");
}

function bindEvents() {
  $("#theme-toggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  $("#cart-open").addEventListener("click", () => drawer(true));
  $$("[data-close-drawer]").forEach(node => node.addEventListener("click", () => drawer(false)));
  $("#checkout-start").addEventListener("click", openCheckout);
  $("#account-open").addEventListener("click", () => { openDialog($("#account-dialog")); if (currentUser) loadOrderHistory(); });
  $$("[data-close-modal]").forEach(button => button.addEventListener("click", () => closeDialog(button.closest("dialog"))));
  $$("dialog").forEach(dialog => dialog.addEventListener("click", event => { if (event.target === dialog) closeDialog(dialog); }));
  $("#dish-search").addEventListener("input", () => { showingAll = false; renderDishes(); });
  $("#categories").addEventListener("click", event => {
    const button = event.target.closest("[data-category]"); if (!button) return;
    selectedCategory = button.dataset.category; showingAll = false; renderCategories(); renderDishes();
  });
  $("#dish-list").addEventListener("click", event => { const add = event.target.closest("[data-add-dish]"); if (add) addToCart(add.dataset.addDish); });
  $("#show-more").addEventListener("click", () => { showingAll = !showingAll; renderDishes(); });
  $("#cart-lines").addEventListener("click", event => {
    const quantity = event.target.closest("[data-quantity]"); if (quantity) return updateQuantity(quantity.dataset.id, Number(quantity.dataset.quantity));
    const remove = event.target.closest("[data-remove]"); if (remove) { cart = cart.filter(item => String(item.id) !== String(remove.dataset.remove)); saveCart(); }
  });
  $("#checkout-form").elements.fulfillment.addEventListener("change", setCheckoutControls);
  $("#checkout-form").elements.payment_method.addEventListener("change", setCheckoutControls);
  $("#checkout-form").addEventListener("submit", submitOrder);
  $("#auth-form").addEventListener("submit", submitAuth);
  $$(".auth-tab").forEach(button => button.addEventListener("click", () => setAuthMode(button.dataset.authMode)));
  $("#sign-out").addEventListener("click", signOut);
  $("#history-refresh").addEventListener("click", loadOrderHistory);
  $("#order-history").addEventListener("click", event => {
    const cancel = event.target.closest("[data-cancel-order]"); if (cancel) return cancelOrder(cancel.dataset.cancelOrder);
    const review = event.target.closest("[data-review-order]"); if (review) openReview(review.dataset.reviewOrder, review.dataset.reviewDish, review.dataset.reviewName);
  });
  $("#review-form").addEventListener("submit", submitReview);
  $("#whatsapp-link").addEventListener("click", event => {
    if (!settings.whatsapp_number) { event.preventDefault(); openDialog($("#account-dialog")); showToast("Ajoute le numéro WhatsApp de la boutique dans Supabase > parametres."); }
  });
  $("#chat-link").addEventListener("click", event => {
    if (!settings.whatsapp_number) { event.preventDefault(); showToast("Le chat WhatsApp sera disponible quand la boutique aura renseigné son numéro."); }
  });
}

setTheme(localStorage.getItem("chezvous-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
renderCart();
bindEvents();
if (isSupabaseConfigured) {
  const { data: { user } } = await supabase.auth.getUser();
  await loadProfile(user);
  supabase.auth.onAuthStateChange((_event, session) => { queueMicrotask(() => loadProfile(session?.user || null)); });
}
await loadStore();
