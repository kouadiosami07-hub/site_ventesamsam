import { supabase, isSupabaseConfigured } from "./supabase-client.js";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf = new Intl.NumberFormat("fr-FR");
const money = v => nf.format(Number(v) || 0) + " FCFA";
const STATUS = { recue: "Reçue", en_preparation: "En préparation", livree: "Livrée", annulee: "Annulée" };
const PAYMENT = { a_payer: "À payer", a_verifier: "À vérifier", valide: "Validé", refuse: "Refusé" };
let user = null, profile = null, settings = null, dishes = [], categories = [], orders = [], promotions = [], reviews = [], toastTimer;

function toast(message) {
  const node = $("#admin-toast"); node.textContent = message; node.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove("show"), 3500);
}
function openDialog(dialog) { if (!dialog.open) dialog.showModal(); }
function closeDialog(dialog) { if (dialog.open) dialog.close(); }
function phone(value) { return String(value || "").replace(/\D/g, ""); }
function whatsapp(message) {
  const number = phone(settings?.whatsapp_number);
  return number ? "https://wa.me/" + number + "?text=" + encodeURIComponent(message) : "";
}
function image(url, alt = "") {
  if (!url || !/^https:\/\//i.test(url)) return null;
  const img = document.createElement("img"); img.src = url; img.alt = alt; img.loading = "lazy"; return img;
}
function option(value, label) { const el = document.createElement("option"); el.value = value; el.textContent = label; return el; }
function setTheme(theme) {
  document.documentElement.dataset.theme = theme; localStorage.setItem("chezvous-theme", theme);
  $("#admin-theme").textContent = theme === "dark" ? "☼" : "◐";
}
function setView(view) {
  $("#admin-login").hidden = view !== "login"; $("#admin-denied").hidden = view !== "denied";
  $("#admin-dashboard").hidden = view !== "dashboard"; $("#admin-signout").hidden = view === "login";
}
async function checkAdmin(account) {
  user = account; profile = null;
  if (!account || !supabase) { setView("login"); return; }
  const { data, error } = await supabase.from("profiles").select("full_name,role").eq("id", account.id).maybeSingle();
  profile = data;
  if (error || data?.role !== "admin") {
    $("#admin-denied-message").textContent = error
      ? "Impossible de lire le profil. Vérifie que le script SQL a été exécuté."
      : "Le compte " + (account.email || "") + " n’a pas le rôle admin. Attribue-le dans Supabase, puis reconnecte-toi.";
    setView("denied"); return;
  }
  $("#admin-name").textContent = profile.full_name || account.email?.split("@")[0] || "admin";
  setView("dashboard"); await loadDashboard();
}
async function signOut() {
  if (supabase) await supabase.auth.signOut();
  user = null; profile = null; setView("login"); toast("Déconnecté.");
}
function empty(target, message) {
  const p = document.createElement("p"); p.className = "empty-state"; p.textContent = message; target.replaceChildren(p);
}
async function loadDashboard() {
  if (!supabase || profile?.role !== "admin") return;
  const results = await Promise.all([
    supabase.from("parametres").select("*").eq("id", true).maybeSingle(),
    supabase.from("categories").select("*").order("sort_order"),
    supabase.from("plats").select("*").order("display_order").order("name"),
    supabase.from("commandes").select("*,lignes_commande(*)").order("created_at", { ascending: false }).limit(200),
    supabase.from("promotions").select("*").order("created_at", { ascending: false }),
    supabase.from("avis").select("id,plat_id,commande_id,rating,comment,created_at,plats(name)").order("created_at", { ascending: false }).limit(500),
  ]);
  const [s, c, d, o, p, r] = results;
  if (s.error || c.error || d.error || o.error) { toast("Certaines données sont indisponibles. Vérifie le rôle admin et les règles RLS."); console.error(s.error || c.error || d.error || o.error); return; }
  settings = s.data || { id: true, whatsapp_number: "", opening_hours: {}, delivery_zones: [], delivery_fee_fcfa: 0 };
  categories = c.data || []; dishes = d.data || []; orders = o.data || []; promotions = p.data || []; reviews = r.data || [];
  renderStats(); renderOrders(); renderCategories(); renderPromotions(); renderReviews(); renderSettings();
}
function renderStats() {
  const delivered = orders.filter(o => o.status === "livree");
  const sales = delivered.reduce((sum, o) => sum + Number(o.total_fcfa || 0), 0);
  const pending = orders.filter(o => ["recue", "en_preparation"].includes(o.status)).length;
  const counts = new Map();
  for (const order of delivered) for (const line of order.lignes_commande || []) counts.set(line.plat_name, (counts.get(line.plat_name) || 0) + Number(line.quantity || 0));
  const popular = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  $("#stat-sales").textContent = nf.format(sales); $("#stat-orders").textContent = nf.format(orders.length);
  $("#stat-pending").textContent = nf.format(pending); $("#orders-badge").textContent = pending;
  $("#stat-popular").textContent = popular?.[0] || "—";
  $("#stat-popular-count").textContent = popular ? popular[1] + " commandés" : "pas encore de ventes livrées";
}
function renderOrders() {
  const list = $("#admin-orders"); list.replaceChildren();
  const filter = $("#order-filter").value;
  const filtered = filter === "all" ? orders : orders.filter(o => o.status === filter);
  if (!filtered.length) return empty(list, "Aucune commande dans cette catégorie.");
  for (const order of filtered) {
    const card = document.createElement("article"); card.className = "admin-order-card";
    const top = document.createElement("div"); top.className = "admin-order-top";
    const heading = document.createElement("div");
    const title = document.createElement("h3"); title.textContent = "Commande · " + order.id.slice(0, 8).toUpperCase();
    const time = document.createElement("small");
    time.textContent = new Date(order.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) + " · prévue " + new Date(order.scheduled_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    heading.append(title, time); const total = document.createElement("b"); total.textContent = money(order.total_fcfa); top.append(heading, total);
    const customer = document.createElement("div"); customer.className = "admin-order-customer";
    customer.textContent = order.customer_name + " · " + order.customer_phone + " · " + (order.fulfillment === "livraison" ? order.delivery_address : "Retrait");
    const lines = document.createElement("div"); lines.className = "admin-order-lines";
    lines.textContent = (order.lignes_commande || []).map(l => l.quantity + " × " + l.plat_name + " (" + money(l.line_total_fcfa ?? l.unit_price_fcfa * l.quantity) + ")").join(" · ");
    const badge = document.createElement("span"); badge.className = "payment-badge" + (["a_payer", "a_verifier"].includes(order.payment_status) ? " waiting" : "");
    badge.textContent = "Paiement : " + (PAYMENT[order.payment_status] || order.payment_status) + (order.payment_method === "livraison" ? " · à la livraison" : " · " + order.payment_method) + (order.payment_reference ? " · Réf. " + order.payment_reference : "");
    const controls = document.createElement("div"); controls.className = "admin-order-controls";
    const statusLabel = document.createElement("label"); statusLabel.textContent = "État de la commande";
    const statusSelect = document.createElement("select"); statusSelect.dataset.orderStatus = order.id;
    for (const [v, label] of Object.entries(STATUS)) statusSelect.append(option(v, label));
    statusSelect.value = order.status; if (order.status === "annulee") statusSelect.disabled = true; statusLabel.append(statusSelect);
    const paymentLabel = document.createElement("label"); paymentLabel.textContent = "État du paiement";
    const paymentSelect = document.createElement("select"); paymentSelect.dataset.paymentStatus = order.id;
    for (const [v, label] of Object.entries(PAYMENT)) paymentSelect.append(option(v, label));
    paymentSelect.value = order.payment_status; paymentLabel.append(paymentSelect);
    const actions = document.createElement("div"); actions.className = "admin-order-actions";
    if (order.payment_method !== "livraison" && order.payment_status === "a_verifier") {
      const approve = document.createElement("button"); approve.className = "mini-button"; approve.type = "button"; approve.textContent = "Valider paiement"; approve.dataset.approvePayment = order.id; actions.append(approve);
      const reject = document.createElement("button"); reject.className = "mini-button danger"; reject.type = "button"; reject.textContent = "Refuser"; reject.dataset.refusePayment = order.id; actions.append(reject);
    }
    const save = document.createElement("button"); save.className = "mini-button"; save.type = "button"; save.textContent = "Enregistrer"; save.dataset.saveOrder = order.id; actions.append(save);
    controls.append(statusLabel, paymentLabel, actions); card.append(top, customer, lines, badge, controls); list.append(card);
  }
}
async function updateOrder(id, status, paymentStatus) {
  const existing = orders.find(item => item.id === id);
  if (existing && existing.status === status && existing.payment_status === paymentStatus) return toast("Aucune modification à enregistrer.");
  const chat = window.open("about:blank", "_blank");
  const { error } = await supabase.rpc("admin_update_commande", { p_order_id: id, p_status: status, p_payment_status: paymentStatus });
  if (error) {
    if (chat) chat.close(); console.error(error);
    toast(error.message.includes("admin_update_commande") ? "Mets à jour les fonctions SQL depuis le script fourni." : "Modification refusée. Vérifie le statut et les droits admin."); return;
  }
  const message = "Mise à jour de la commande " + id.slice(0, 8).toUpperCase() + " : statut " + STATUS[status] + ", paiement " + PAYMENT[paymentStatus] + ".";
  const url = whatsapp(message); if (chat && url) chat.location.href = url; else if (chat) chat.close();
  toast(url ? "Commande enregistrée. WhatsApp est ouvert." : "Commande enregistrée. Ajoute le numéro WhatsApp dans Boutique."); await loadDashboard();
}
function renderDishes() {
  const list = $("#admin-dishes"); list.replaceChildren();
  const filter = $("#dish-category-filter").value;
  const filtered = filter === "all" ? dishes : dishes.filter(d => String(d.category_id || "") === filter);
  $("#dish-admin-count").textContent = filtered.length + " plat(s)";
  if (!filtered.length) return empty(list, "Aucun plat. Ajoute le premier avec le bouton ci-dessus.");
  for (const dish of filtered) {
    const row = document.createElement("article"); row.className = "admin-dish-card";
    const thumb = document.createElement("div"); thumb.className = "admin-dish-thumb"; const img = image(dish.photo_url, dish.name); if (img) thumb.append(img); else thumb.textContent = "🍲";
    const main = document.createElement("div"); main.className = "admin-dish-main";
    const title = document.createElement("h3"); title.textContent = dish.name;
    const desc = document.createElement("p"); desc.textContent = dish.description || "Pas de description.";
    const detail = document.createElement("small"); const category = categories.find(c => c.id === dish.category_id)?.name || "Sans catégorie";
    detail.textContent = money(dish.price_fcfa) + " · " + category + " · " + (dish.available ? "Disponible" : "Indisponible") + " · Stock : " + (dish.stock == null ? "illimité" : dish.stock);
    main.append(title, desc, detail);
    const actions = document.createElement("div"); actions.className = "admin-dish-actions";
    for (const [label, attr] of [["Modifier", "editDish"], [dish.available ? "Indisponible" : "Disponible", "toggleDish"], ["Supprimer", "deleteDish"]]) {
      const b = document.createElement("button"); b.className = "mini-button" + (attr === "deleteDish" ? " danger" : ""); b.type = "button"; b.textContent = label; b.dataset[attr] = dish.id; actions.append(b);
    }
    row.append(thumb, main, actions); list.append(row);
  }
}
function renderCategories() {
  const filter = $("#dish-category-filter"), selected = filter.value;
  filter.replaceChildren(option("all", "Toutes les catégories"));
  const dishSelect = $("#dish-form").elements.category_id; dishSelect.replaceChildren(option("", "Sans catégorie"));
  const list = $("#category-admin-list"); list.replaceChildren();
  for (const category of categories) {
    filter.append(option(category.id, category.name)); dishSelect.append(option(category.id, category.name));
    const chip = document.createElement("span"); chip.className = "category-admin-item"; chip.append(document.createTextNode(category.name));
    const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "×"; remove.dataset.deleteCategory = category.id; remove.setAttribute("aria-label", "Supprimer " + category.name);
    chip.append(remove); list.append(chip);
  }
  if ([...filter.options].some(o => o.value === selected)) filter.value = selected;
  renderDishes();
}
function openDish(dish = null) {
  const form = $("#dish-form"); form.reset();
  form.elements.id.value = dish?.id || ""; form.elements.name.value = dish?.name || "";
  form.elements.description.value = dish?.description || ""; form.elements.price_fcfa.value = dish?.price_fcfa ?? "";
  form.elements.stock.value = dish?.stock ?? ""; form.elements.display_order.value = dish?.display_order ?? 0;
  form.elements.available.checked = dish?.available ?? true; form.elements.category_id.value = dish?.category_id || "";
  $("#dish-dialog-title").textContent = dish ? "Modifier un plat" : "Ajouter un plat"; $("#dish-error").textContent = "";
  openDialog($("#dish-dialog"));
}
function slugify(text) { return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
async function uploadMedia(file, prefix) {
  if (!file) return null;
  if (file.size > 50 * 1024 * 1024) throw new Error("Fichier trop volumineux (maximum 50 Mo).");
  const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"];
  if (!allowed.includes(file.type)) throw new Error("Format de fichier non accepté.");
  const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
  const path = prefix + "/" + Date.now() + "-" + crypto.randomUUID() + "." + ext;
  const { error } = await supabase.storage.from("boutique-media").upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  return supabase.storage.from("boutique-media").getPublicUrl(path).data.publicUrl;
}
async function saveDish(event) {
  event.preventDefault();
  const form = event.currentTarget, fd = new FormData(form), errorNode = $("#dish-error"); errorNode.textContent = "";
  const id = String(fd.get("id") || ""), name = String(fd.get("name")).trim();
  const price = Number(fd.get("price_fcfa")), rawStock = String(fd.get("stock") || "").trim();
  const stock = rawStock === "" ? null : Number(rawStock);
  if (!name || !Number.isSafeInteger(price) || price < 0 || (stock != null && (!Number.isSafeInteger(stock) || stock < 0))) { errorNode.textContent = "Vérifie le nom, le prix et le stock."; return; }
  const existing = dishes.find(d => d.id === id), button = form.querySelector('button[type="submit"]');
  button.disabled = true; button.textContent = "Enregistrement…";
  try {
    const uploaded = await uploadMedia(form.elements.photo.files[0], "plats");
    const payload = {
      name, description: String(fd.get("description") || "").trim(), category_id: String(fd.get("category_id") || "") || null,
      price_fcfa: price, stock, available: form.elements.available.checked && (stock == null || stock > 0),
      display_order: Number(fd.get("display_order")) || 0, photo_url: uploaded || existing?.photo_url || null,
    };
    const result = id ? await supabase.from("plats").update(payload).eq("id", id) : await supabase.from("plats").insert(payload);
    if (result.error) throw result.error;
    closeDialog($("#dish-dialog")); toast(id ? "Plat modifié." : "Plat ajouté."); await loadDashboard();
  } catch (error) { errorNode.textContent = error.message || "Impossible d’enregistrer le plat."; }
  finally { button.disabled = false; button.textContent = "Enregistrer le plat →"; }
}
async function toggleDish(id) {
  const dish = dishes.find(d => d.id === id); if (!dish) return;
  const { error } = await supabase.from("plats").update({ available: !dish.available }).eq("id", id);
  if (error) return toast("Impossible de modifier la disponibilité.");
  toast(dish.available ? "Plat marqué indisponible." : "Plat disponible."); await loadDashboard();
}
async function deleteDish(id) {
  const dish = dishes.find(d => d.id === id); if (!dish || !confirm("Supprimer « " + dish.name + " » ?")) return;
  const { error } = await supabase.from("plats").delete().eq("id", id);
  if (error) return toast("Impossible de supprimer ce plat.");
  toast("Plat supprimé."); await loadDashboard();
}
async function saveCategory(event) {
  event.preventDefault(); const name = String(new FormData(event.currentTarget).get("name")).trim();
  let slug = slugify(name); if (!slug) return toast("Choisis un nom de catégorie.");
  if (categories.some(c => c.slug === slug)) slug += "-" + Date.now().toString().slice(-5);
  const { error } = await supabase.from("categories").insert({ name, slug, sort_order: categories.length, active: true });
  if (error) return toast("Cette catégorie existe peut-être déjà.");
  event.currentTarget.reset(); toast("Catégorie ajoutée."); await loadDashboard();
}
async function deleteCategory(id) {
  const category = categories.find(c => c.id === id); if (!category || !confirm("Supprimer la catégorie « " + category.name + " » ? Les plats resteront au menu sans catégorie.")) return;
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) return toast("Impossible de supprimer la catégorie.");
  toast("Catégorie supprimée."); await loadDashboard();
}
function renderPromotions() {
  const list = $("#admin-promotions"); list.replaceChildren();
  if (!promotions.length) return empty(list, "Aucune promotion publiée.");
  for (const promo of promotions) {
    const row = document.createElement("article"); row.className = "admin-promo-card";
    const thumb = document.createElement("div"); thumb.className = "admin-promo-thumb";
    if (promo.media_url && promo.media_type === "video") { const video = document.createElement("video"); video.src = promo.media_url; video.controls = true; video.preload = "none"; thumb.append(video); }
    else { const img = image(promo.media_url, promo.title); if (img) thumb.append(img); else thumb.textContent = promo.media_type === "texte" ? "✦" : "▧"; }
    const copy = document.createElement("div"); copy.className = "admin-promo-copy";
    const title = document.createElement("h3"); title.textContent = promo.title;
    const desc = document.createElement("p"); desc.textContent = promo.description;
    const date = document.createElement("small"); date.textContent = (promo.active ? "Publiée" : "Masquée") + " · " + new Date(promo.starts_at).toLocaleDateString("fr-FR");
    copy.append(title, desc, date); const actions = document.createElement("div"); actions.className = "admin-dish-actions";
    const toggle = document.createElement("button"); toggle.className = "mini-button"; toggle.type = "button"; toggle.textContent = promo.active ? "Masquer" : "Publier"; toggle.dataset.togglePromotion = promo.id;
    const remove = document.createElement("button"); remove.className = "mini-button danger"; remove.type = "button"; remove.textContent = "Supprimer"; remove.dataset.deletePromotion = promo.id;
    actions.append(toggle, remove); row.append(thumb, copy, actions); list.append(row);
  }
}
async function savePromotion(event) {
  event.preventDefault(); const form = event.currentTarget, fd = new FormData(form), errorNode = $("#promotion-error"); errorNode.textContent = "";
  const start = fd.get("starts_at") ? new Date(String(fd.get("starts_at"))) : new Date();
  const end = fd.get("ends_at") ? new Date(String(fd.get("ends_at"))) : null;
  if (end && end <= start) { errorNode.textContent = "La date de fin doit venir après la date de début."; return; }
  const button = form.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = "Publication…";
  try {
    const mediaUrl = await uploadMedia(form.elements.media.files[0], "promotions");
    const result = await supabase.from("promotions").insert({
      title: String(fd.get("title")).trim(), description: String(fd.get("description") || "").trim(),
      media_type: String(fd.get("media_type")), media_url: mediaUrl,
      discount_percent: fd.get("discount_percent") === "" ? null : Number(fd.get("discount_percent")),
      starts_at: start.toISOString(), ends_at: end?.toISOString() || null, active: true,
    });
    if (result.error) throw result.error;
    closeDialog($("#promotion-dialog")); form.reset(); toast("Promotion publiée."); await loadDashboard();
  } catch (error) { errorNode.textContent = error.message || "Impossible de publier cette promotion."; }
  finally { button.disabled = false; button.textContent = "Publier →"; }
}
async function togglePromotion(id) {
  const promo = promotions.find(p => p.id === id); if (!promo) return;
  const { error } = await supabase.from("promotions").update({ active: !promo.active }).eq("id", id);
  if (error) return toast("Impossible de modifier cette promotion.");
  toast(promo.active ? "Promotion masquée." : "Promotion publiée."); await loadDashboard();
}
async function deletePromotion(id) {
  const promo = promotions.find(p => p.id === id); if (!promo || !confirm("Supprimer la promotion « " + promo.title + " » ?")) return;
  const { error } = await supabase.from("promotions").delete().eq("id", id);
  if (error) return toast("Impossible de supprimer cette promotion.");
  toast("Promotion supprimée."); await loadDashboard();
}
function renderReviews() {
  const list = $("#admin-reviews"); list.replaceChildren();
  if (!reviews.length) { $("#average-rating").textContent = ""; return empty(list, "Aucun avis publié pour le moment."); }
  const avg = reviews.reduce((sum, r) => sum + Number(r.rating), 0) / reviews.length;
  $("#average-rating").textContent = "★ " + avg.toFixed(1) + " / 5 · " + reviews.length + " avis";
  for (const review of reviews) {
    const card = document.createElement("article"); card.className = "admin-review-card";
    const content = document.createElement("div"); const title = document.createElement("h3"); title.textContent = review.plats?.name || "Plat supprimé";
    const stars = document.createElement("div"); stars.className = "review-stars"; stars.textContent = "★".repeat(review.rating) + "☆".repeat(5 - review.rating);
    const comment = document.createElement("p"); comment.textContent = review.comment || "Avis sans commentaire.";
    const date = document.createElement("small"); date.textContent = new Date(review.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
    content.append(title, stars, comment, date);
    const remove = document.createElement("button"); remove.className = "mini-button danger"; remove.type = "button"; remove.textContent = "Supprimer"; remove.dataset.deleteReview = review.id;
    card.append(content, remove); list.append(card);
  }
}
async function deleteReview(id) {
  if (!confirm("Supprimer cet avis ?")) return;
  const { error } = await supabase.from("avis").delete().eq("id", id);
  if (error) return toast("Impossible de supprimer cet avis.");
  toast("Avis supprimé."); await loadDashboard();
}
function renderSettings() {
  if (!settings) return; const form = $("#settings-form");
  form.elements.shop_name.value = settings.shop_name || ""; form.elements.whatsapp_number.value = settings.whatsapp_number || "";
  form.elements.delivery_fee_fcfa.value = settings.delivery_fee_fcfa ?? 0;
  form.elements.max_displayed_dishes.value = settings.max_displayed_dishes ?? 100;
  form.elements.opening_hours.value = JSON.stringify(settings.opening_hours || {}, null, 2);
  form.elements.delivery_zones.value = JSON.stringify(settings.delivery_zones || [], null, 2);
  form.elements.pickup_enabled.checked = settings.pickup_enabled !== false; form.elements.delivery_enabled.checked = settings.delivery_enabled !== false;
  form.elements.about_text.value = settings.about_text || "";
}
async function saveSettings(event) {
  event.preventDefault(); const form = event.currentTarget, fd = new FormData(form), errorNode = $("#settings-error"); errorNode.textContent = "";
  let hours, zones;
  try { hours = JSON.parse(String(fd.get("opening_hours") || "{}")); zones = JSON.parse(String(fd.get("delivery_zones") || "[]")); }
  catch { errorNode.textContent = "Le JSON des horaires ou des zones est invalide."; return; }
  if (!Array.isArray(zones)) { errorNode.textContent = "Les zones doivent être une liste JSON, par exemple [\\"Cocody\\",\\"Marcory\\"]."; return; }
  const fee = Number(fd.get("delivery_fee_fcfa")), max = Number(fd.get("max_displayed_dishes"));
  if (!Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(max) || max < 1 || max > 1000) { errorNode.textContent = "Vérifie les frais et le nombre maximum de plats."; return; }
  const { error } = await supabase.from("parametres").update({
    shop_name: String(fd.get("shop_name")).trim(), whatsapp_number: phone(fd.get("whatsapp_number")),
    delivery_fee_fcfa: fee, max_displayed_dishes: max, opening_hours: hours, delivery_zones: zones,
    pickup_enabled: form.elements.pickup_enabled.checked, delivery_enabled: form.elements.delivery_enabled.checked,
    about_text: String(fd.get("about_text") || "").trim(),
  }).eq("id", true);
  if (error) { errorNode.textContent = "Impossible d’enregistrer. Vérifie le format et les règles RLS."; return; }
  toast("Informations de la boutique enregistrées."); await loadDashboard();
}
function bindEvents() {
  $("#admin-theme").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  $("#admin-signout").addEventListener("click", signOut); $("#denied-signout").addEventListener("click", signOut);
  $("#admin-login-form").addEventListener("submit", async event => {
    event.preventDefault(); const fd = new FormData(event.currentTarget), errorNode = $("#admin-login-error"); errorNode.textContent = "";
    if (!supabase) { errorNode.textContent = "Ajoute la configuration Supabase dans js/config.js."; return; }
    const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = "Connexion…";
    const { data, error } = await supabase.auth.signInWithPassword({ email: String(fd.get("email")).trim(), password: String(fd.get("password")) });
    button.disabled = false; button.innerHTML = 'Me connecter <span>→</span>';
    if (error) { errorNode.textContent = "Email ou mot de passe incorrect."; return; }
    await checkAdmin(data.user);
  });
  $$(".admin-tab").forEach(button => button.addEventListener("click", () => {
    $$(".admin-tab").forEach(item => item.classList.toggle("active", item === button));
    $$(".admin-panel").forEach(panel => panel.classList.toggle("active", panel.id === "panel-" + button.dataset.panel));
  }));
  $("#refresh-dashboard").addEventListener("click", loadDashboard);
  $("#order-filter").addEventListener("change", renderOrders);
  $("#admin-orders").addEventListener("click", event => {
    const approve = event.target.closest("[data-approve-payment]");
    if (approve) { const order = orders.find(o => o.id === approve.dataset.approvePayment); return updateOrder(order.id, order.status, "valide"); }
    const reject = event.target.closest("[data-refuse-payment]");
    if (reject) { const order = orders.find(o => o.id === reject.dataset.refusePayment); return updateOrder(order.id, order.status, "refuse"); }
    const save = event.target.closest("[data-save-order]");
    if (save) {
      const id = save.dataset.saveOrder;
      const status = $('[data-order-status="' + CSS.escape(id) + '"]')?.value;
      const payment = $('[data-payment-status="' + CSS.escape(id) + '"]')?.value;
      if (status && payment) updateOrder(id, status, payment);
    }
  });
  $("#dish-category-filter").addEventListener("change", renderDishes);
  $("#add-dish").addEventListener("click", () => openDish());
  $("#admin-dishes").addEventListener("click", event => {
    const edit = event.target.closest("[data-edit-dish]"); if (edit) return openDish(dishes.find(d => d.id === edit.dataset.editDish));
    const toggle = event.target.closest("[data-toggle-dish]"); if (toggle) return toggleDish(toggle.dataset.toggleDish);
    const remove = event.target.closest("[data-delete-dish]"); if (remove) return deleteDish(remove.dataset.deleteDish);
  });
  $("#dish-form").addEventListener("submit", saveDish); $("#category-form").addEventListener("submit", saveCategory);
  $("#category-admin-list").addEventListener("click", event => { const b = event.target.closest("[data-delete-category]"); if (b) deleteCategory(b.dataset.deleteCategory); });
  $("#add-promotion").addEventListener("click", () => { $("#promotion-form").reset(); $("#promotion-error").textContent = ""; openDialog($("#promotion-dialog")); });
  $("#promotion-form").addEventListener("submit", savePromotion);
  $("#admin-promotions").addEventListener("click", event => {
    const toggle = event.target.closest("[data-toggle-promotion]"); if (toggle) return togglePromotion(toggle.dataset.togglePromotion);
    const remove = event.target.closest("[data-delete-promotion]"); if (remove) deletePromotion(remove.dataset.deletePromotion);
  });
  $("#admin-reviews").addEventListener("click", event => { const b = event.target.closest("[data-delete-review]"); if (b) deleteReview(b.dataset.deleteReview); });
  $("#settings-form").addEventListener("submit", saveSettings);
  $$("[data-close-admin]").forEach(b => b.addEventListener("click", () => closeDialog(b.closest("dialog"))));
  $$("dialog").forEach(d => d.addEventListener("click", event => { if (event.target === d) closeDialog(d); }));
}
setTheme(localStorage.getItem("chezvous-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
bindEvents();
if (!isSupabaseConfigured) $("#admin-login-error").textContent = "Ajoute la configuration Supabase dans js/config.js avant de te connecter.";
else {
  const { data: { user: account } } = await supabase.auth.getUser(); await checkAdmin(account);
  supabase.auth.onAuthStateChange((_event, session) => { queueMicrotask(() => checkAdmin(session?.user || null)); });
}
