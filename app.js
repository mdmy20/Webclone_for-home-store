// MDYProperty — Next-Gen Architectural Real Estate Store Engine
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
    roiPercent: 11.8,
    landArea: 240,
    buildingArea: 310,
    bedrooms: "4+1 KT",
    bathrooms: "4 KM",
    certificate: "SHM & PBG Lengkap",
    lifestyle: ["5 Menit Tol BSD", "Solar 5.5kWp", "Bebas Banjir +42 mdpl"],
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
    roiPercent: 12.4,
    landArea: 220,
    buildingArea: 340,
    bedrooms: "4+1 KT",
    bathrooms: "4+1 KM",
    certificate: "SHM Pecah Unit",
    lifestyle: ["10 Menit SCBD", "Private Pool", "Smart Lock Biometric"],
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
    roiPercent: 13.1,
    landArea: 300,
    buildingArea: 380,
    bedrooms: "5+1 KT",
    bathrooms: "5 KM",
    certificate: "SHM & PBG Siap",
    lifestyle: ["600m Stasiun MRT Cipete", "Kolam Renang 12m", "Marmer Carrara"],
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
    roiPercent: 10.5,
    landArea: 135,
    buildingArea: 190,
    bedrooms: "3+1 KT",
    bathrooms: "3 KM",
    certificate: "SHM Pecah Unit",
    lifestyle: ["Rooftop Sky Deck", "Cross Ventilation", "3 Menit RS Pondok Indah Bintaro"],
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
    name: "Atelier-04 Smart Home",
    category: "Smart Compact",
    location: "Alam Sutera, Tangerang",
    price: 1680000000,
    oldPrice: 1790000000,
    availability: "Tersedia (4 Unit)",
    isNew: false,
    isBestSeller: true,
    roiPercent: 11.2,
    landArea: 105,
    buildingArea: 145,
    bedrooms: "3 KT",
    bathrooms: "3 KM",
    certificate: "SHM Pecah Unit",
    lifestyle: ["Full IoT Automation", "EV Wallbox Ready", "Solar Panel 3.2kWp"],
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
    roiPercent: 12.0,
    landArea: 210,
    buildingArea: 245,
    bedrooms: "4 KT",
    bathrooms: "3 KM",
    certificate: "SHM & PBG Lengkap",
    lifestyle: ["Elevasi +920 mdpl", "Mountain View", "Perapian Modern"],
    description:
      "Hunian pegunungan berkonsep linear pavilion dengan pemandangan lembah Dago, perapian modern, dan dek kayu terbuka.",
    images: [
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-7",
    name: "Clifftop Glass Sanctuary",
    category: "Luxury Villa",
    location: "Pecatu, Uluwatu — Bali",
    price: 5650000000,
    oldPrice: 5900000000,
    availability: "Tersedia (2 Unit)",
    isNew: true,
    isBestSeller: true,
    roiPercent: 14.6,
    landArea: 340,
    buildingArea: 410,
    bedrooms: "4+1 KT",
    bathrooms: "5 KM",
    certificate: "SHM & Pondok Wisata",
    lifestyle: ["Ocean Sunset View", "Infinity Pool 15m", "Passive Yield 14%/Thn"],
    description:
      "Villa tebing tropis kontemporer menghadap Samudra Hindia dengan infinity pool 15 meter, sunken lounge, dan izin kelola sewa harian premium.",
    images: [
      "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-8",
    name: "Veranda Urban Courtyard",
    category: "Tropical Townhouse",
    location: "Senopati, Jakarta Selatan",
    price: 4350000000,
    oldPrice: null,
    availability: "Tersedia (2 Unit)",
    isNew: false,
    isBestSeller: false,
    roiPercent: 11.9,
    landArea: 165,
    buildingArea: 280,
    bedrooms: "4+1 KT",
    bathrooms: "4 KM",
    certificate: "SHM Pecah Unit",
    lifestyle: ["Private Lift Ready", "3 Menit SCBD", "Double Glass Acoustic"],
    description:
      "Townhouse eksklusif di jantung Senopati dengan kaca kedap suara berlapis, instalasi lift rumah, dan taman vertikal privat.",
    images: [
      "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1000&q=85"
    ]
  }
];

const FLOORPLAN_ROOMS = {
  living: {
    code: "RUANG 01 / LIVING",
    title: "01. Grand Living & Dining",
    desc: "Ruang keluarga utama dengan plafon void setinggi 6,4 meter dan pintu geser kaca Low-E penuh yang terhubung tanpa sekat ke area kolam renang dalam.",
    size: "52 m² (8.0m × 6.5m)",
    ceiling: "6.4 Meter (Void)",
    material: "Italian Travertine Slab",
    lux: "680 LUX (Optimal)",
    lightStatus: "CAHAYA ALAMI: SANGAT TINGGI",
    img: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=800&q=80"
  },
  courtyard: {
    code: "RUANG 02 / COURTYARD",
    title: "02. Courtyard & Plunge Pool",
    desc: "Taman tengah terbuka dengan kolam renang air garam 9 meter dan dek kayu ulin yang menjadi pusat sirkulasi udara silang ke seluruh rumah.",
    size: "36 m² (5.5m × 6.5m)",
    ceiling: "Open Sky (Terbuka)",
    material: "Kayu Ulin & Batu Sukabumi",
    lux: "1.200 LUX (Outdoor)",
    lightStatus: "CAHAYA ALAMI: LANGSUNG",
    img: "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=800&q=80"
  },
  kitchen: {
    code: "RUANG 03 / KITCHEN",
    title: "03. Chef Island Kitchen",
    desc: "Dapur bersih bergaya galeri dengan meja pulau marmer monolitik 3,2 meter, kompor induksi tanam, dan kabinet kayu walnut tahan lembap.",
    size: "29 m² (4.5m × 6.5m)",
    ceiling: "3.4 Meter",
    material: "Carrara Marble & Walnut",
    lux: "520 LUX (Terang)",
    lightStatus: "CAHAYA ALAMI: TIMUR & UTARA",
    img: "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=800&q=80"
  },
  master: {
    code: "RUANG 04 / MASTER SUITE",
    title: "04. Master Garden Suite",
    desc: "Kamar tidur utama menghadap taman privat dengan kaca sudut akustik, walk-in closet luas, dan kamar mandi en-suite dilengkapi freestanding bathtub.",
    size: "43 m² (9.5m × 4.5m)",
    ceiling: "3.6 Meter",
    material: "Parket Jati Solid Grade A",
    lux: "450 LUX (Teduh Nyaman)",
    lightStatus: "CAHAYA ALAMI: PAGI LEMBUT",
    img: "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=800&q=80"
  },
  garage: {
    code: "RUANG 05 / EV GARAGE",
    title: "05. EV Smart Garage & Foyer",
    desc: "Garasi 3 mobil sejajar dilengkapi EV Wallbox Charger 22kW, lantai epoxy anti-slip, dan foyer masuk dengan smart biometric door lock.",
    size: "38 m² (8.5m × 4.5m)",
    ceiling: "3.2 Meter",
    material: "Architectural Matte Epoxy",
    lux: "340 LUX (Sensor Otomatis)",
    lightStatus: "PENCAHAYAAN: SENSOR LED",
    img: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80"
  }
};

const BOOKING_FEE_PER_UNIT = 25000000;

let state = {
  filter: "all",
  search: "",
  sort: "featured",
  cart: [],
  wishlist: ["prop-1"],
  compare: ["prop-1", "prop-2"],
  activeProperty: null
};

function formatRupiah(amount) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(amount);
}

function estimateMonthlyKpr(price, dpPercent = 20, annualRate = 3.65, years = 15) {
  const principal = price * (1 - dpPercent / 100);
  const monthlyRate = annualRate / 100 / 12;
  const months = years * 12;
  const payment =
    (principal * monthlyRate * Math.pow(1 + monthlyRate, months)) /
    (Math.pow(1 + monthlyRate, months) - 1);
  return Math.round(payment);
}

// Render Property Catalog
function renderCatalog() {
  const grid = document.getElementById("propertyGrid");
  const countEl = document.getElementById("catalogResultCount");
  const resetBtn = document.getElementById("resetFilterBtn");
  document.getElementById("wishlistCount").textContent = state.wishlist.length;

  let filtered = PROPERTIES.filter((item) => {
    if (state.filter === "new" && !item.isNew) return false;
    if (state.filter === "bestseller" && !item.isBestSeller) return false;
    if (state.filter === "wishlist" && !state.wishlist.includes(item.id)) return false;
    if (
      !["all", "new", "bestseller", "wishlist"].includes(state.filter) &&
      item.category !== state.filter
    ) {
      return false;
    }

    if (state.search.trim() !== "") {
      const q = state.search.toLowerCase();
      const match =
        item.name.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.lifestyle && item.lifestyle.join(" ").toLowerCase().includes(q));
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
  } else if (state.sort === "roi-desc") {
    filtered.sort((a, b) => b.roiPercent - a.roiPercent);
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
    if (emptyResetBtn) emptyResetBtn.addEventListener("click", resetFilters);
    return;
  }

  grid.innerHTML = filtered
    .map((prop) => {
      const inWish = state.wishlist.includes(prop.id);
      const inComp = state.compare.includes(prop.id);
      const estKpr = estimateMonthlyKpr(prop.price);

      return `
      <article class="property-card reveal-item">
        <div>
          <div class="property-card-header">
            <span class="chip chip-secondary">${prop.category}</span>
            <div class="card-utility-btns">
              <button type="button" class="icon-pill-btn ${inComp ? "active" : ""}" data-toggle-compare="${prop.id}">
                ${inComp ? "✓ Compared" : "+ Compare"}
              </button>
              <button type="button" class="icon-pill-btn ${inWish ? "active" : ""}" data-toggle-wish="${prop.id}" aria-label="Simpan ke Favorit">
                ♥
              </button>
            </div>
          </div>

          <div class="property-img-wrap">
            <img src="${prop.images[0]}" alt="${prop.name}" class="property-img" loading="lazy" />
            <span class="availability-tag">${prop.availability}</span>
            <span class="roi-tag">ROI +${prop.roiPercent}%/thn</span>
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

          <div class="property-lifestyle-badges">
            ${(prop.lifestyle || [])
              .map((tag) => `<span class="lifestyle-mini">${tag}</span>`)
              .join("")}
          </div>
        </div>

        <div>
          <div class="property-price-block">
            <span class="overline-text" style="display:block;">HARGA JUAL RESMI</span>
            <span class="property-price">${formatRupiah(prop.price)}</span>
            ${
              prop.oldPrice
                ? `<span class="property-old-price">${formatRupiah(prop.oldPrice)}</span>`
                : ""
            }
            <span class="property-est-kpr">Est. KPR: ${formatRupiah(estKpr)} / bln (DP 20%)</span>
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
    `;
    })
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

// Interactive Sun-Path & Floorplan Simulator
function updateSunSimulation(hour) {
  const h = Number(hour);
  const label = `${String(h).padStart(2, "0")}:00 WIB`;
  document.getElementById("sunTimeLabel").textContent = label;

  const progress = (h - 6) / 15; // 0 to 1
  const cx = Math.round(90 + progress * 620);
  const cy = Math.round(180 - Math.sin(progress * Math.PI) * 130);

  const orb = document.getElementById("svgSunOrb");
  const bgRect = document.getElementById("svgBgRect");
  const titleEl = document.getElementById("sunConditionTitle");
  const badgeEl = document.getElementById("sunAzimuthBadge");

  if (orb) {
    orb.setAttribute("cx", cx);
    orb.setAttribute("cy", cy);
  }

  if (h >= 6 && h <= 10) {
    bgRect.setAttribute("fill", "#F0F9FF");
    orb.setAttribute("fill", "rgba(37, 99, 235, 0.25)");
    titleEl.textContent = `${label} — Cahaya Pagi Timur (Optimal untuk Ruang Keluarga & Master Suite)`;
    badgeEl.textContent = `ELEVASI MATAHARI: ${15 + (h - 6) * 12}° TIMUR`;
  } else if (h >= 11 && h <= 15) {
    bgRect.setAttribute("fill", "#FFFFFF");
    orb.setAttribute("fill", "rgba(91, 56, 37, 0.25)");
    titleEl.textContent = `${label} — Zenit Siang Hari (Atap Overstek Menahan Panas Langsung ke Kaca)`;
    badgeEl.textContent = `ELEVASI MATAHARI: 78° ZENIT UTARA-SELATAN`;
  } else if (h >= 16 && h <= 18) {
    bgRect.setAttribute("fill", "#FEF3C7");
    orb.setAttribute("fill", "rgba(91, 56, 37, 0.38)");
    titleEl.textContent = `${label} — Golden Hour Barat (Sinar Hangat Sore di Courtyard & Plunge Pool)`;
    badgeEl.textContent = `ELEVASI MATAHARI: 24° BARAT`;
  } else {
    bgRect.setAttribute("fill", "#DBEAFE");
    orb.setAttribute("fill", "rgba(17, 24, 39, 0.35)");
    titleEl.textContent = `${label} — Mode Malam Arsitektural (Warm Indirect LED 2700K Aktif Otomatis)`;
    badgeEl.textContent = `PENCAHAYAAN MALAM: SMART DALI SCENE`;
  }
}

function selectFloorplanRoom(roomKey) {
  const room = FLOORPLAN_ROOMS[roomKey];
  if (!room) return;

  document.querySelectorAll(".fp-room").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-room") === roomKey);
  });

  document.getElementById("roomCodeBadge").textContent = room.code;
  document.getElementById("roomLightStatus").textContent = room.lightStatus;
  document.getElementById("roomTitle").textContent = room.title;
  document.getElementById("roomDesc").textContent = room.desc;
  document.getElementById("roomSizeMetric").textContent = room.size;
  document.getElementById("roomCeilingMetric").textContent = room.ceiling;
  document.getElementById("roomMaterialMetric").textContent = room.material;
  document.getElementById("roomLuxMetric").textContent = room.lux;
  document.getElementById("roomPreviewImg").src = room.img;
}

// Smart KPR & 10-Year ROI Engine
function updateKprSimulator() {
  const price = Number(document.getElementById("kprPriceRange").value);
  const dpPercent = Number(document.getElementById("kprDpRange").value);
  const tenor = Number(document.getElementById("kprTenorRange").value);
  const rate = Number(document.getElementById("kprBankSelect").value);

  const dpAmount = Math.round(price * (dpPercent / 100));
  const principal = price - dpAmount;
  const monthly = estimateMonthlyKpr(price, dpPercent, rate, tenor);
  const minIncome = Math.round(monthly * 2.8);
  const rentalYield = Math.round(price * 0.07);

  document.getElementById("kprPriceLabel").textContent = formatRupiah(price);
  document.getElementById("kprDpLabel").textContent = `${dpPercent}% (${formatRupiah(dpAmount)})`;
  document.getElementById("kprTenorLabel").textContent = `${tenor} Tahun (${tenor * 12} Bulan)`;
  document.getElementById("kprMonthlyResult").textContent = `${formatRupiah(monthly)} / bln`;
  document.getElementById("kprLoanPrincipal").textContent = formatRupiah(principal);
  document.getElementById("kprMinIncome").textContent = `${formatRupiah(minIncome)}/bln`;
  document.getElementById("kprRentalYield").textContent = `${formatRupiah(rentalYield)} / thn (Yield ~7%)`;

  const formatShortBio = (val) => `${(val / 1000000000).toFixed(2)} M`;
  document.getElementById("roiValNow").textContent = formatShortBio(price);
  document.getElementById("roiVal3Y").textContent = formatShortBio(price * Math.pow(1.1, 3));
  document.getElementById("roiVal5Y").textContent = formatShortBio(price * Math.pow(1.1, 5));
  document.getElementById("roiVal10Y").textContent = formatShortBio(price * Math.pow(1.1, 10));
}

// Instant Property Valuation Engine (Sell Your Home)
function updatePropertyValuation() {
  const landRate = Number(document.getElementById("valZone").value);
  const buildRate = Number(document.getElementById("valCondition").value);
  const landArea = Math.max(20, Number(document.getElementById("valLand").value || 0));
  const buildArea = Math.max(20, Number(document.getElementById("valBuild").value || 0));

  const estimated = landArea * landRate + buildArea * buildRate;
  const lowRange = Math.round(estimated * 0.95);
  const highRange = Math.round(estimated * 1.06);

  document.getElementById("valuationPriceOutput").textContent = formatRupiah(estimated);
  document.getElementById("valuationRangeOutput").textContent =
    `Rentang Transaksi Cepat: ${formatRupiah(lowRange)} – ${formatRupiah(highRange)} • Komisi Sukses 1.5%`;
}

// Comparison Dock & Matrix
function updateCompareDock() {
  const dock = document.getElementById("compareDock");
  const chipsEl = document.getElementById("compareChips");

  if (state.compare.length === 0) {
    dock.hidden = true;
    return;
  }

  dock.hidden = false;
  chipsEl.innerHTML = state.compare
    .map((id) => {
      const p = PROPERTIES.find((item) => item.id === id);
      return p
        ? `<span class="chip chip-secondary">${p.name}</span>`
        : "";
    })
    .join("");
}

function openCompareModal() {
  const container = document.getElementById("compareTableContainer");
  const items = state.compare
    .map((id) => PROPERTIES.find((p) => p.id === id))
    .filter(Boolean);

  if (items.length === 0) return;

  container.innerHTML = `
    <table class="compare-table">
      <thead>
        <tr>
          <th>Parameter Arsitektur</th>
          ${items.map((p) => `<th>${p.name}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Lokasi Kawasan</strong></td>
          ${items.map((p) => `<td>${p.location}</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Harga Jual Resmi</strong></td>
          ${items.map((p) => `<td class="text-primary"><strong>${formatRupiah(p.price)}</strong></td>`).join("")}
        </tr>
        <tr>
          <td><strong>Harga per m² Bangunan</strong></td>
          ${items.map((p) => `<td>${formatRupiah(Math.round(p.price / p.buildingArea))} / m²</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Luas Tanah / Bangunan</strong></td>
          ${items.map((p) => `<td>LT ${p.landArea} m² / LB ${p.buildingArea} m²</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Kamar Tidur & Mandi</strong></td>
          ${items.map((p) => `<td>${p.bedrooms} • ${p.bathrooms}</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Proyeksi ROI Tahunan</strong></td>
          ${items.map((p) => `<td><strong>+${p.roiPercent}% / tahun</strong></td>`).join("")}
        </tr>
        <tr>
          <td><strong>Estimasi Cicilan KPR (DP 20%)</strong></td>
          ${items.map((p) => `<td>${formatRupiah(estimateMonthlyKpr(p.price))} / bln</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Legalitas Sertifikat</strong></td>
          ${items.map((p) => `<td>${p.certificate}</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Aksi Pemesanan</strong></td>
          ${items
            .map(
              (p) =>
                `<td><button type="button" class="btn btn-primary btn-full" data-add-cart="${p.id}">Booking Unit</button></td>`
            )
            .join("")}
        </tr>
      </tbody>
    </table>
  `;

  const modal = document.getElementById("compareModal");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

// Open Property Detail Modal
function openPropertyDetail(propId) {
  const prop = PROPERTIES.find((p) => p.id === propId);
  if (!prop) return;
  state.activeProperty = prop;

  document.getElementById("detailCategoryChip").textContent = prop.category;
  document.getElementById("detailRoiChip").textContent = `ROI +${prop.roiPercent}%/THN`;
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
    <div>EST. KPR: ${formatRupiah(estimateMonthlyKpr(prop.price))}/bln</div>
  `;

  const modal = document.getElementById("detailModal");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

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

  closeModals();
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
  ["detailModal", "cartModal", "accountModal", "compareModal"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.hidden = true;
      el.setAttribute("aria-hidden", "true");
    }
  });
}

// Initialize Everything
document.addEventListener("DOMContentLoaded", () => {
  renderCatalog();
  updateCartUI();
  updateCompareDock();
  updateKprSimulator();
  updatePropertyValuation();

  // Live Architectural CAD Coordinates HUD
  window.addEventListener("mousemove", (e) => {
    const hud = document.getElementById("hudCoords");
    if (hud) {
      const x = String(e.clientX).padStart(4, "0");
      const y = String(e.clientY).padStart(4, "0");
      hud.textContent = `CAD X:${x} Y:${y} | SCALE 1:100`;
    }
  });

  // Blueprint CAD Mode Toggle
  document.getElementById("blueprintToggleBtn").addEventListener("click", (e) => {
    const active = document.body.classList.toggle("blueprint-mode");
    e.target.textContent = active
      ? "[MATIKAN BLUEPRINT CAD MODE]"
      : "[AKTIFKAN BLUEPRINT CAD MODE]";
  });

  // Sun-Path Slider & SVG Room Clicks
  document.getElementById("sunTimeSlider").addEventListener("input", (e) => {
    updateSunSimulation(e.target.value);
  });

  document.querySelectorAll(".fp-room").forEach((roomEl) => {
    roomEl.addEventListener("click", () => {
      selectFloorplanRoom(roomEl.getAttribute("data-room"));
    });
  });

  // KPR Simulator Inputs
  ["kprPriceRange", "kprDpRange", "kprTenorRange", "kprBankSelect"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateKprSimulator);
    document.getElementById(id).addEventListener("change", updateKprSimulator);
  });

  // Instant Property Valuation Inputs
  ["valZone", "valCondition", "valLand", "valBuild"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updatePropertyValuation);
    document.getElementById(id).addEventListener("change", updatePropertyValuation);
  });

  // Live Sell-Your-Home Form Submission -> Adds directly to Catalog
  document.getElementById("sellListingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("sellTitle").value;
    const category = document.getElementById("sellCategory").value;
    const location = document.getElementById("sellLocation").value;
    const price = Number(document.getElementById("sellPrice").value);
    const beds = document.getElementById("sellBeds").value;
    const lt = Number(document.getElementById("sellLT").value);
    const lb = Number(document.getElementById("sellLB").value);

    const newProp = {
      id: "prop-user-" + Date.now(),
      name,
      category,
      location,
      price,
      oldPrice: null,
      availability: "Listing Baru (Verified Owner)",
      isNew: true,
      isBestSeller: false,
      roiPercent: 11.5,
      landArea: lt,
      buildingArea: lb,
      bedrooms: beds,
      bathrooms: "3 KM",
      certificate: "SHM Verified",
      lifestyle: ["Owner Direct Listing", "SHM Siap AJB"],
      description: `Properti eksklusif ${name} berlokasi di ${location} dengan luas tanah ${lt}m² dan luas bangunan ${lb}m².`,
      images: [
        "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
        "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85"
      ]
    };

    PROPERTIES.unshift(newProp);
    setFilter("all");
    const feedback = document.getElementById("sellFeedback");
    feedback.hidden = false;
    feedback.textContent = `Berhasil! Properti "${name}" telah tayang di urutan pertama Katalog MDYProperty.`;
    e.target.reset();
    setTimeout(() => {
      document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
    }, 600);
  });

  // Filter buttons
  document.getElementById("filterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;
    setFilter(btn.getAttribute("data-filter"));
  });

  document.getElementById("wishlistFilterBtn").addEventListener("click", () => {
    setFilter("wishlist");
    document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
  });

  document.querySelectorAll("[data-filter-trigger]").forEach((link) => {
    link.addEventListener("click", () => {
      setFilter(link.getAttribute("data-filter-trigger"));
    });
  });

  document.querySelectorAll("[data-category-select]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setFilter(btn.getAttribute("data-category-select"));
      document.getElementById("shop").scrollIntoView({ behavior: "smooth" });
    });
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderCatalog();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderCatalog();
  });

  document.getElementById("resetFilterBtn").addEventListener("click", resetFilters);

  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("mainNav").classList.toggle("open");
  });

  // Compare Dock Buttons
  document.getElementById("openCompareModalBtn").addEventListener("click", openCompareModal);
  document.getElementById("clearCompareBtn").addEventListener("click", () => {
    state.compare = [];
    updateCompareDock();
    renderCatalog();
  });

  // Delegated Body Actions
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

    const wishBtn = e.target.closest("[data-toggle-wish]");
    if (wishBtn) {
      const id = wishBtn.getAttribute("data-toggle-wish");
      const idx = state.wishlist.indexOf(id);
      if (idx > -1) state.wishlist.splice(idx, 1);
      else state.wishlist.push(id);
      renderCatalog();
      return;
    }

    const compBtn = e.target.closest("[data-toggle-compare]");
    if (compBtn) {
      const id = compBtn.getAttribute("data-toggle-compare");
      const idx = state.compare.indexOf(id);
      if (idx > -1) {
        state.compare.splice(idx, 1);
      } else if (state.compare.length < 3) {
        state.compare.push(id);
      }
      updateCompareDock();
      renderCatalog();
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

  // Detail Modal -> Send to KPR Simulator
  document.getElementById("detailSimKprBtn").addEventListener("click", () => {
    if (!state.activeProperty) return;
    const priceInput = document.getElementById("kprPriceRange");
    priceInput.value = state.activeProperty.price;
    updateKprSimulator();
    closeModals();
    document.getElementById("kpr-simulator").scrollIntoView({ behavior: "smooth" });
  });

  // Detail Modal -> Add to Cart
  document.getElementById("detailAddToCartBtn").addEventListener("click", () => {
    if (!state.activeProperty) return;
    const paymentPlan = document.getElementById("paymentPlanSelect").value;
    const interiorSelect = document.getElementById("interiorOptionSelect");
    const interiorOption = interiorSelect.value;
    const addonPrice = Number(
      interiorSelect.options[interiorSelect.selectedIndex].getAttribute("data-addon") || 0
    );
    const qty = Number(document.getElementById("detailQtyInput").value || 1);

    addToCart(state.activeProperty.id, {
      paymentPlan,
      interiorOption,
      addonPrice,
      qty
    });
  });

  document.getElementById("cartToggleBtn").addEventListener("click", openCartModal);
  document.getElementById("accountBtn").addEventListener("click", () => {
    const m = document.getElementById("accountModal");
    m.hidden = false;
    m.setAttribute("aria-hidden", "false");
  });
  document.getElementById("closeDetailBtn").addEventListener("click", closeModals);
  document.getElementById("closeCartBtn").addEventListener("click", closeModals);
  document.getElementById("closeAccountBtn").addEventListener("click", closeModals);
  document.getElementById("closeCompareBtn").addEventListener("click", closeModals);

  // Viewing Form Submit
  document.getElementById("viewingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("visitorName").value;
    const unit = document.getElementById("visitorUnit").value;
    const date = document.getElementById("visitorDate").value;
    const feedback = document.getElementById("viewingFeedback");
    feedback.hidden = false;
    feedback.textContent = `Terima kasih, ${name}! Jadwal survei untuk unit "${unit}" pada tanggal ${date} telah tercatat.`;
    e.target.reset();
  });

  // Demo Checkout Form Submit
  document.getElementById("checkoutForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const buyerName = document.getElementById("buyerName").value;
    const buyerPhone = document.getElementById("buyerPhone").value;
    const orderCode = "MDY-SPR-" + Math.floor(100000 + Math.random() * 900000);

    const successBox = document.getElementById("checkoutSuccessBox");
    successBox.hidden = false;
    successBox.innerHTML = `
      <span class="chip chip-primary">SURAT PEMESANAN RUMAH (SPR) TERBIT</span>
      <h4 style="margin: 8px 0;">Nomor Referensi Resmi: ${orderCode}</h4>
      <p class="body-sm-text">
        Terima kasih, <strong>${buyerName}</strong>. Dokumen reservasi unit Anda telah tercatat. Konsultan Legal MDYProperty akan menghubungi WhatsApp <strong>${buyerPhone}</strong> untuk verifikasi jadwal survei dan penandatanganan PPJB.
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
