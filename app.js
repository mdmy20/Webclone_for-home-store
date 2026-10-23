// MDYProperty — Interactive Store Catalog, Property Detail Modal, & Reservation Cart
const PROPERTIES = [
  {
    id: "prop-1",
    name: "Monolith Concrete House",
    category: "Minimalist House",
    location: "BSD Green District, Tangerang Selatan",
    price: 3450000000,
    oldPrice: 3650000000,
    availability: "Tersedia (2 Unit)",
    isNew: true,
    isBestSeller: true,
    landArea: 240,
    buildingArea: 310,
    bedrooms: "4+1 KT",
    bathrooms: "4 KM",
    certificate: "SHM & IMB Lengkap",
    description:
      "Hunian arsitektural bergaya brutalist-minimalis dengan fasad beton ekspos presisi, langit-langit double-height 6,4 meter, dan bukaan kaca penuh menghadap taman internal.",
    images: [
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-2",
    name: "Terrazza House 09",
    category: "Luxury Villa",
    location: "Kemang Timur, Jakarta Selatan",
    price: 3950000000,
    oldPrice: 4200000000,
    availability: "Best Seller (1 Unit)",
    isNew: false,
    isBestSeller: true,
    landArea: 220,
    buildingArea: 340,
    bedrooms: "4+1 KT",
    bathrooms: "4+1 KM",
    certificate: "SHM Pecah Unit",
    description:
      "Rumah 3 lantai dengan konsep courtyard tropis modern, dilengkapi private plunge pool, teras kayu ulin Kalimantan, dan garasi 3 mobil.",
    images: [
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-3",
    name: "Kava Courtyard Residence",
    category: "Luxury Villa",
    location: "Cipete Utara, Jakarta Selatan",
    price: 4850000000,
    oldPrice: null,
    availability: "Tersedia (Ready Stock)",
    isNew: true,
    isBestSeller: true,
    landArea: 300,
    buildingArea: 380,
    bedrooms: "5+1 KT",
    bathrooms: "5 KM",
    certificate: "SHM & PBG Siap",
    description:
      "Villa resor di tengah Jakarta Selatan dengan kolam renang 12 meter, ruang kerja menghadap taman, dan dapur pulau marmer Carrara.",
    images: [
      "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-4",
    name: "Sora Tropical Townhouse",
    category: "Tropical Townhouse",
    location: "Bintaro Sektor 7, Tangerang Selatan",
    price: 2150000000,
    oldPrice: 2300000000,
    availability: "Tersedia (3 Unit)",
    isNew: true,
    isBestSeller: false,
    landArea: 135,
    buildingArea: 190,
    bedrooms: "3+1 KT",
    bathrooms: "3 KM",
    certificate: "SHM Pecah Unit",
    description:
      "Townhouse tropis 2,5 lantai dengan ventilasi silang alami, void ruang keluarga tinggi, dan rooftop deck untuk bersantai sore hari.",
    images: [
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566752355-35792bedcfea?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-5",
    name: "atelier-04 Smart Home",
    category: "Smart Compact",
    location: "Alam Sutera, Tangerang",
    price: 1680000000,
    oldPrice: 1790000000,
    availability: "Tersedia (4 Unit)",
    isNew: false,
    isBestSeller: true,
    landArea: 105,
    buildingArea: 145,
    bedrooms: "3 KT",
    bathrooms: "3 KM",
    certificate: "SHM Pecah Unit",
    description:
      "Rumah kompak cerdas dengan smart door lock, kontrol pencahayaan otomatis, panel surya atap 3.2 kWp, dan ruang kerja ergonomis.",
    images: [
      "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-6",
    name: "Nordic Pine Pavilion",
    category: "Minimalist House",
    location: "Dago Pakar, Bandung Utara",
    price: 2790000000,
    oldPrice: null,
    availability: "Unit Terbatas (1 Unit)",
    isNew: true,
    isBestSeller: false,
    landArea: 210,
    buildingArea: 245,
    bedrooms: "4 KT",
    bathrooms: "3 KM",
    certificate: "SHM & IMB Lengkap",
    description:
      "Hunian pegunungan berkonsep linear pavilion dengan pemandangan lembah Dago, perapian modern, dan dek kayu terbuka.",
    images: [
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1000&q=85"
    ]
  }
];

const BOOKING_FEE_PER_UNIT = 25000000;

let state = {
  filter: "all",
  search: "",
  sort: "featured",
  cart: [],
  activeProperty: null
};

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(amount);
}

// Render Property Catalog
function renderCatalog() {
  const grid = document.getElementById("propertyGrid");
  const countEl = document.getElementById("catalogResultCount");
  const resetBtn = document.getElementById("resetFilterBtn");

  let filtered = PROPERTIES.filter((item) => {
    if (state.filter === "new" && !item.isNew) return false;
    if (state.filter === "bestseller" && !item.isBestSeller) return false;
    if (
      state.filter !== "all" &&
      state.filter !== "new" &&
      state.filter !== "bestseller" &&
      item.category !== state.filter
    ) {
      return false;
    }

    if (state.search.trim() !== "") {
      const q = state.search.toLowerCase();
      const match =
        item.name.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  if (state.sort === "price-asc") {
    filtered.sort((a, b) => a.price - b.price);
  } else if (state.sort === "price-desc") {
    filtered.sort((a, b) => b.price - a.price);
  } else if (state.sort === "area-desc") {
    filtered.sort((a, b) => b.buildingArea - a.buildingArea);
  }

  countEl.textContent = `Menampilkan ${filtered.length} dari ${PROPERTIES.length} unit hunian kurasi`;
  resetBtn.hidden = state.filter === "all" && state.search.trim() === "";

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="card" style="grid-column: 1 / -1; text-align: center; padding: 40px;">
        <h3>Unit properti tidak ditemukan</h3>
        <p class="body-sm-text" style="margin: 8px 0 16px;">Coba kata kunci pencarian atau kategori hunian lainnya.</p>
        <button type="button" class="btn btn-primary" id="emptyResetBtn">Tampilkan Semua Rumah</button>
      </div>
    `;
    const emptyResetBtn = document.getElementById("emptyResetBtn");
    if (emptyResetBtn) {
      emptyResetBtn.addEventListener("click", resetFilters);
    }
    return;
  }

  grid.innerHTML = filtered
    .map(
      (prop) => `
      <article class="property-card">
        <div>
          <div class="property-card-header">
            <span class="chip chip-secondary">${prop.category}</span>
            ${prop.isNew ? '<span class="chip chip-primary">NEW</span>' : ""}
          </div>

          <div class="property-img-wrap">
            <img src="${prop.images[0]}" alt="${prop.name}" class="property-img" loading="lazy" />
            <span class="availability-tag">${prop.availability}</span>
          </div>

          <p class="overline-text property-location">${prop.location}</p>
          <h3 class="property-name">${prop.name}</h3>

          <div class="property-specs">
            <span>LT ${prop.landArea}m²</span>
            <span>•</span>
            <span>LB ${prop.buildingArea}m²</span>
            <span>•</span>
            <span>${prop.bedrooms}</span>
            <span>•</span>
            <span>${prop.bathrooms}</span>
          </div>
        </div>

        <div>
          <div class="property-price-block">
            <span class="overline-text" style="display:block;">HARGA CASH / KPR</span>
            <span class="property-price">${formatRupiah(prop.price)}</span>
            ${
              prop.oldPrice
                ? `<span class="property-old-price">${formatRupiah(prop.oldPrice)}</span>`
                : ""
            }
          </div>

          <div class="property-card-actions">
            <button type="button" class="btn btn-secondary" data-quick-view="${prop.id}">
              Detail Rumah
            </button>
            <button type="button" class="btn btn-primary" data-add-cart="${prop.id}">
              Add to Cart
            </button>
          </div>
        </div>
      </article>
    `
    )
    .join("");
}

function setFilter(newFilter) {
  state.filter = newFilter;
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    const active = btn.getAttribute("data-filter") === newFilter;
    btn.classList.toggle("active", active);
    btn.classList.toggle("btn-primary", active);
    btn.classList.toggle("btn-secondary", !active);
  });
  renderCatalog();
}

function resetFilters() {
  state.search = "";
  const searchInput = document.getElementById("searchInput");
  if (searchInput) searchInput.value = "";
  setFilter("all");
}

// Open Property Detail Modal
function openPropertyDetail(propId) {
  const prop = PROPERTIES.find((p) => p.id === propId);
  if (!prop) return;
  state.activeProperty = prop;

  document.getElementById("detailCategoryChip").textContent = prop.category;
  document.getElementById("detailLocation").textContent = prop.location;
  document.getElementById("detailTitle").textContent = prop.name;
  document.getElementById("detailPrice").textContent = formatRupiah(prop.price);
  document.getElementById("detailOldPrice").textContent = prop.oldPrice
    ? formatRupiah(prop.oldPrice)
    : "";
  document.getElementById("detailAvailability").textContent = prop.availability;
  document.getElementById("detailDescription").textContent = prop.description;
  document.getElementById("detailQtyInput").value = 1;
  document.getElementById("interiorOptionSelect").selectedIndex = 0;

  const mainImg = document.getElementById("detailMainImage");
  mainImg.src = prop.images[0];
  mainImg.alt = prop.name;

  const thumbsContainer = document.getElementById("detailThumbs");
  thumbsContainer.innerHTML = prop.images
    .map(
      (imgUrl, idx) => `
      <button type="button" class="detail-thumb-btn ${idx === 0 ? "active" : ""}" data-thumb-url="${imgUrl}">
        <img src="${imgUrl}" alt="${prop.name} foto ${idx + 1}" />
      </button>
    `
    )
    .join("");

  document.getElementById("detailSpecs").innerHTML = `
    <div>LUAS TANAH: ${prop.landArea} m²</div>
    <div>LUAS BANGUNAN: ${prop.buildingArea} m²</div>
    <div>KAMAR TIDUR: ${prop.bedrooms}</div>
    <div>KAMAR MANDI: ${prop.bathrooms}</div>
    <div>LEGALITAS: ${prop.certificate}</div>
    <div>BOOKING FEE: Rp 25.000.000</div>
  `;

  const modal = document.getElementById("detailModal");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

// Add Property to Reservation Cart
function addToCart(propId, options = {}) {
  const prop = PROPERTIES.find((p) => p.id === propId);
  if (!prop) return;

  const paymentPlan = options.paymentPlan || "Cash Keras (Diskon Promo)";
  const interiorOption = options.interiorOption || "Standard Architectural Finish";
  const addonPrice = Number(options.addonPrice || 0);
  const qty = Math.max(1, Number(options.qty || 1));

  const existingIndex = state.cart.findIndex(
    (item) =>
      item.id === prop.id &&
      item.paymentPlan === paymentPlan &&
      item.interiorOption === interiorOption
  );

  if (existingIndex > -1) {
    state.cart[existingIndex].qty += qty;
  } else {
    state.cart.push({
      id: prop.id,
      name: prop.name,
      location: prop.location,
      unitPrice: prop.price + addonPrice,
      paymentPlan,
      interiorOption,
      qty
    });
  }

  updateCartUI();
  openCartModal();
}

function removeFromCart(index) {
  state.cart.splice(index, 1);
  updateCartUI();
}

function updateCartUI() {
  const totalUnits = state.cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById("cartCount").textContent = totalUnits;

  const listEl = document.getElementById("cartItemsContainer");
  const summarySection = document.getElementById("cartSummarySection");
  const successBox = document.getElementById("checkoutSuccessBox");
  successBox.hidden = true;

  if (state.cart.length === 0) {
    listEl.innerHTML = `
      <div class="card" style="text-align: center; padding: 28px;">
        <p class="body-md-text"><strong>Keranjang Booking Anda masih kosong.</strong></p>
        <p class="body-sm-text" style="margin-top: 6px;">Pilih unit rumah di katalog untuk memulai reservasi unit atau pengajuan KPR.</p>
      </div>
    `;
    summarySection.hidden = true;
    return;
  }

  summarySection.hidden = false;

  let propertyTotal = 0;
  let bookingTotal = 0;

  listEl.innerHTML = state.cart
    .map((item, idx) => {
      const lineTotal = item.unitPrice * item.qty;
      const lineBooking = BOOKING_FEE_PER_UNIT * item.qty;
      propertyTotal += lineTotal;
      bookingTotal += lineBooking;

      return `
        <div class="cart-item">
          <div>
            <div class="cart-item-title">${item.name} (×${item.qty} Unit)</div>
            <div class="cart-item-meta">${item.location}</div>
            <div class="cart-item-meta">Skema: <strong>${item.paymentPlan}</strong></div>
            <div class="cart-item-meta">Interior: <strong>${item.interiorOption}</strong></div>
            <div class="body-sm-text" style="color: var(--color-primary); font-weight: 700; margin-top: 6px;">
              Harga Unit: ${formatRupiah(lineTotal)}
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-secondary" data-remove-cart="${idx}">Hapus</button>
          </div>
        </div>
      `;
    })
    .join("");

  document.getElementById("summaryPropertyTotal").textContent = formatRupiah(propertyTotal);
  document.getElementById("summaryBookingTotal").textContent = formatRupiah(bookingTotal);
}

function openCartModal() {
  const modal = document.getElementById("cartModal");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

function closeModals() {
  ["detailModal", "cartModal", "accountModal"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.hidden = true;
      el.setAttribute("aria-hidden", "true");
    }
  });
}

// Event Listeners Setup
document.addEventListener("DOMContentLoaded", () => {
  renderCatalog();
  updateCartUI();

  // Filter buttons
  document.getElementById("filterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;
    setFilter(btn.getAttribute("data-filter"));
  });

  // Nav & Footer filter triggers
  document.querySelectorAll("[data-filter-trigger]").forEach((link) => {
    link.addEventListener("click", () => {
      setFilter(link.getAttribute("data-filter-trigger"));
    });
  });

  // Category cards
  document.querySelectorAll("[data-category-select]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.getAttribute("data-category-select");
      setFilter(cat);
      document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
    });
  });

  // Search input
  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderCatalog();
  });

  // Sort select
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderCatalog();
  });

  // Reset filter button
  document.getElementById("resetFilterBtn").addEventListener("click", resetFilters);

  // Mobile Menu toggle
  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("mainNav").classList.toggle("open");
  });

  // Delegated clicks for Quick View, Add to Cart, Thumbnails, Remove Cart
  document.body.addEventListener("click", (e) => {
    const quickViewBtn = e.target.closest("[data-quick-view]");
    if (quickViewBtn) {
      openPropertyDetail(quickViewBtn.getAttribute("data-quick-view"));
      return;
    }

    const addCartBtn = e.target.closest("[data-add-cart]");
    if (addCartBtn) {
      addToCart(addCartBtn.getAttribute("data-add-cart"));
      return;
    }

    const thumbBtn = e.target.closest("[data-thumb-url]");
    if (thumbBtn) {
      const url = thumbBtn.getAttribute("data-thumb-url");
      document.getElementById("detailMainImage").src = url;
      document.querySelectorAll(".detail-thumb-btn").forEach((b) => b.classList.remove("active"));
      thumbBtn.classList.add("active");
      return;
    }

    const removeBtn = e.target.closest("[data-remove-cart]");
    if (removeBtn) {
      removeFromCart(Number(removeBtn.getAttribute("data-remove-cart")));
      return;
    }

    if (e.target.classList.contains("modal-backdrop")) {
      closeModals();
    }
  });

  // Modal Add to Cart button
  document.getElementById("detailAddToCartBtn").addEventListener("click", () => {
    if (!state.activeProperty) return;
    const paymentPlan = document.getElementById("paymentPlanSelect").value;
    const interiorSelect = document.getElementById("interiorOptionSelect");
    const interiorOption = interiorSelect.value;
    const addonPrice = Number(
      interiorSelect.options[interiorSelect.selectedIndex].getAttribute("data-addon") || 0
    );
    const qty = Number(document.getElementById("detailQtyInput").value || 1);

    closeModals();
    addToCart(state.activeProperty.id, {
      paymentPlan,
      interiorOption,
      addonPrice,
      qty
    });
  });

  // Open/Close Modals
  document.getElementById("cartToggleBtn").addEventListener("click", openCartModal);
  document.getElementById("accountBtn").addEventListener("click", () => {
    const m = document.getElementById("accountModal");
    m.hidden = false;
    m.setAttribute("aria-hidden", "false");
  });
  document.getElementById("closeDetailBtn").addEventListener("click", closeModals);
  document.getElementById("closeCartBtn").addEventListener("click", closeModals);
  document.getElementById("closeAccountBtn").addEventListener("click", closeModals);

  // Viewing Form Submit
  document.getElementById("viewingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("visitorName").value;
    const unit = document.getElementById("visitorUnit").value;
    const date = document.getElementById("visitorDate").value;
    const feedback = document.getElementById("viewingFeedback");
    feedback.hidden = false;
    feedback.textContent = `Terima kasih, ${name}! Jadwal survei untuk unit "${unit}" pada tanggal ${date} telah tercatat. Konsultan MDYProperty akan menghubungi WhatsApp Anda.`;
    e.target.reset();
  });

  // Demo Checkout Form Submit
  document.getElementById("checkoutForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const buyerName = document.getElementById("buyerName").value;
    const buyerPhone = document.getElementById("buyerPhone").value;
    const orderCode = "MDY-" + Math.floor(100000 + Math.random() * 900000);

    const successBox = document.getElementById("checkoutSuccessBox");
    successBox.hidden = false;
    successBox.innerHTML = `
      <span class="chip chip-primary">PENGAJUAN PEMESANAN DITERIMA</span>
      <h4 style="margin: 8px 0;">Nomor Referensi SPR: ${orderCode}</h4>
      <p class="body-sm-text">
        Terima kasih, <strong>${buyerName}</strong>. Pengajuan pemesanan rumah Anda (Demo Checkout) telah tercatat. Tim Legal & Konsultan MDYProperty akan menghubungi <strong>${buyerPhone}</strong> untuk verifikasi jadwal survei dan pengiriman dokumen Surat Pemesanan Rumah (SPR).
      </p>
    `;
    state.cart = [];
    document.getElementById("cartCount").textContent = "0";
    e.target.reset();
  });

  // Sign In Form
  document.getElementById("signInForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value;
    document.getElementById("accountBtn").textContent = email.split("@")[0];
    closeModals();
  });
});
