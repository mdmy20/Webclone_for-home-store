// MDYProperty — Follow.Art Inspired Nexus Card & Connectory Engine
const PROPERTIES = [
  {
    id: "prop-1",
    indexCode: "No. 01",
    name: "Monolith Concrete House",
    category: "Minimalist House",
    location: "BSD Green District, Tangerang Selatan",
    price: 3450000000,
    oldPrice: 3650000000,
    availability: "Available (2 Units)",
    isNew: true,
    isBestSeller: true,
    featuredDark: true,
    archMask: true,
    roiPercent: 11.8,
    landArea: 240,
    buildingArea: 310,
    bedrooms: "4+1 Beds",
    bathrooms: "4 Baths",
    certificate: "SHM & PBG Verified",
    description:
      "Brutalist-minimalist concrete residence featuring a 6.4-meter double-height void, low-E floor-to-ceiling glass walls, and an internal saltwater courtyard.",
    images: [
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-2",
    indexCode: "No. 02",
    name: "Terrazza House 09",
    category: "Luxury Villa",
    location: "Kemang Timur, Jakarta Selatan",
    price: 3950000000,
    oldPrice: 4200000000,
    availability: "Best Seller (1 Unit)",
    isNew: false,
    isBestSeller: true,
    featuredDark: false,
    archMask: false,
    roiPercent: 12.4,
    landArea: 220,
    buildingArea: 340,
    bedrooms: "4+1 Beds",
    bathrooms: "4+1 Baths",
    certificate: "SHM Individual",
    description:
      "Three-story tropical residence anchored by an inner courtyard plunge pool, Kalimantan ironwood louvers, and a 3-car smart garage.",
    images: [
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600573472550-8090b5e0745e?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-3",
    indexCode: "No. 03",
    name: "Kava Courtyard Residence",
    category: "Luxury Villa",
    location: "Cipete Utara, Jakarta Selatan",
    price: 4850000000,
    oldPrice: null,
    availability: "Ready Stock",
    isNew: true,
    isBestSeller: true,
    featuredDark: false,
    archMask: true,
    roiPercent: 13.1,
    landArea: 300,
    buildingArea: 380,
    bedrooms: "5+1 Beds",
    bathrooms: "5 Baths",
    certificate: "SHM & PBG Ready",
    description:
      "Resort sanctuary 600 meters from Cipete MRT station, complete with a 12-meter lap pool, garden study studio, and monolithic Carrara marble kitchen.",
    images: [
      "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-4",
    indexCode: "No. 04",
    name: "Sora Tropical Townhouse",
    category: "Tropical Townhouse",
    location: "Bintaro Sektor 7, Tangerang Selatan",
    price: 2150000000,
    oldPrice: 2300000000,
    availability: "Available (3 Units)",
    isNew: true,
    isBestSeller: false,
    featuredDark: false,
    archMask: false,
    roiPercent: 10.5,
    landArea: 135,
    buildingArea: 190,
    bedrooms: "3+1 Beds",
    bathrooms: "3 Baths",
    certificate: "SHM Individual",
    description:
      "2.5-story tropical townhouse designed for passive cross-ventilation, featuring a sunlit atrium void and an elevated sunset rooftop deck.",
    images: [
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566752355-35792bedcfea?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-5",
    indexCode: "No. 05",
    name: "Atelier-04 Smart Home",
    category: "Smart Compact",
    location: "Alam Sutera, Tangerang",
    price: 1680000000,
    oldPrice: 1790000000,
    availability: "Available (4 Units)",
    isNew: false,
    isBestSeller: true,
    featuredDark: true,
    archMask: false,
    roiPercent: 11.2,
    landArea: 105,
    buildingArea: 145,
    bedrooms: "3 Beds",
    bathrooms: "3 Baths",
    certificate: "SHM Individual",
    description:
      "Compact architectural home with DALI automated lighting scenes, 3.2kWp solar roof integration, biometric access, and acoustic work studio.",
    images: [
      "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-6",
    indexCode: "No. 06",
    name: "Nordic Pine Pavilion",
    category: "Minimalist House",
    location: "Dago Pakar, Bandung Utara",
    price: 2790000000,
    oldPrice: null,
    availability: "Limited (1 Unit)",
    isNew: true,
    isBestSeller: false,
    featuredDark: false,
    archMask: true,
    roiPercent: 12.0,
    landArea: 210,
    buildingArea: 245,
    bedrooms: "4 Beds",
    bathrooms: "3 Baths",
    certificate: "SHM & PBG Ready",
    description:
      "Highland linear pavilion at +920m elevation overlooking the Dago valley, crafted with charred timber, architectural glass, and a warm hearth lounge.",
    images: [
      "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-7",
    indexCode: "No. 07",
    name: "Clifftop Glass Sanctuary",
    category: "Luxury Villa",
    location: "Pecatu, Uluwatu — Bali",
    price: 5650000000,
    oldPrice: 5900000000,
    availability: "Available (2 Units)",
    isNew: true,
    isBestSeller: true,
    featuredDark: true,
    archMask: true,
    roiPercent: 14.6,
    landArea: 340,
    buildingArea: 410,
    bedrooms: "4+1 Beds",
    bathrooms: "5 Baths",
    certificate: "SHM & Villa License",
    description:
      "Contemporary limestone and glass cliffside villa facing the Indian Ocean, featuring a 15-meter cantilevered infinity pool and sunken firepit lounge.",
    images: [
      "https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85"
    ]
  },
  {
    id: "prop-8",
    indexCode: "No. 08",
    name: "Veranda Urban Courtyard",
    category: "Tropical Townhouse",
    location: "Senopati, Jakarta Selatan",
    price: 4350000000,
    oldPrice: null,
    availability: "Available (2 Units)",
    isNew: false,
    isBestSeller: false,
    featuredDark: false,
    archMask: false,
    roiPercent: 11.9,
    landArea: 165,
    buildingArea: 280,
    bedrooms: "4+1 Beds",
    bathrooms: "4 Baths",
    certificate: "SHM Individual",
    description:
      "Refined vertical residence 3 minutes from SCBD with double-glazed acoustic facades, private home elevator shaft, and suspended courtyard gardens.",
    images: [
      "https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=85",
      "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1000&q=85"
    ]
  }
];

const FLOORPLAN_ROOMS = {
  living: {
    code: "ROOM 01 / LIVING",
    title: "01. Grand Living & Dining",
    desc: "Ruang keluarga utama dengan plafon void setinggi 6,4 meter dan pintu geser kaca Low-E penuh yang terhubung tanpa sekat ke area kolam renang dalam.",
    size: "52 m² (8.0m × 6.5m)",
    ceiling: "6.4 Meters",
    material: "Travertine Slab",
    lux: "680 LUX",
    lightStatus: "DAYLIGHT: HIGH",
    img: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=800&q=80"
  },
  courtyard: {
    code: "ROOM 02 / COURTYARD",
    title: "02. Courtyard & Plunge Pool",
    desc: "Taman tengah terbuka dengan kolam renang air garam 9 meter dan dek kayu ulin yang menjadi pusat sirkulasi udara silang ke seluruh rumah.",
    size: "36 m² (5.5m × 6.5m)",
    ceiling: "Open Sky",
    material: "Ironwood & Sukabumi Stone",
    lux: "1,200 LUX",
    lightStatus: "DAYLIGHT: DIRECT",
    img: "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=800&q=80"
  },
  kitchen: {
    code: "ROOM 03 / KITCHEN",
    title: "03. Chef Island Kitchen",
    desc: "Dapur bersih bergaya galeri dengan meja pulau marmer monolitik 3,2 meter, kompor induksi tanam, dan kabinet kayu walnut.",
    size: "29 m² (4.5m × 6.5m)",
    ceiling: "3.4 Meters",
    material: "Carrara Marble",
    lux: "520 LUX",
    lightStatus: "DAYLIGHT: EAST-NORTH",
    img: "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=800&q=80"
  },
  master: {
    code: "ROOM 04 / MASTER SUITE",
    title: "04. Master Garden Suite",
    desc: "Kamar tidur utama menghadap taman privat dengan kaca sudut akustik, walk-in closet luas, dan kamar mandi en-suite.",
    size: "43 m² (9.5m × 4.5m)",
    ceiling: "3.6 Meters",
    material: "Solid Teak Parquet",
    lux: "450 LUX",
    lightStatus: "DAYLIGHT: SOFT MORNING",
    img: "https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=800&q=80"
  },
  garage: {
    code: "ROOM 05 / EV GARAGE",
    title: "05. Smart EV Garage (3 Cars)",
    desc: "Garasi 3 mobil sejajar dilengkapi EV Wallbox Charger 22kW, lantai epoxy anti-slip, dan foyer masuk dengan smart biometric door lock.",
    size: "38 m² (8.5m × 4.5m)",
    ceiling: "3.2 Meters",
    material: "Matte Architectural Epoxy",
    lux: "340 LUX",
    lightStatus: "LIGHTING: MOTION DALI",
    img: "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80"
  }
};

const BOOKING_FEE_PER_UNIT = 25000000;

let state = {
  filter: "all",
  search: "",
  sort: "featured",
  viewMode: "grid", // 'grid' (Nexus Cards) or 'list' (Connectory Index)
  cart: [],
  wishlist: ["prop-1"],
  compare: [],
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

// Render Connectory (Nexus Cards Grid OR Directory Index List)
function renderConnectory() {
  const container = document.getElementById("propertyContainer");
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
  } else if (state.sort === "roi-desc") {
    filtered.sort((a, b) => b.roiPercent - a.roiPercent);
  }

  countEl.textContent = `Showing ${filtered.length} of ${PROPERTIES.length} curated residences`;
  resetBtn.hidden = state.filter === "all" && state.search.trim() === "";

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="editorial-card" style="text-align: center; padding: 60px 24px;">
        <h3 style="font-size:24px; margin-bottom:8px;">No matching residences found</h3>
        <p class="body-sm-text" style="margin-bottom:20px;">Try clearing your search filter or exploring another architectural typology.</p>
        <button type="button" class="btn btn-primary" id="emptyResetBtn">Show All Residences</button>
      </div>
    `;
    const emptyResetBtn = document.getElementById("emptyResetBtn");
    if (emptyResetBtn) emptyResetBtn.addEventListener("click", resetFilters);
    return;
  }

  // INDEX LIST VIEW (Follow.Art Connectory Row Mode)
  if (state.viewMode === "list") {
    container.innerHTML = `
      <div class="directory-list">
        ${filtered
          .map(
            (prop) => `
          <div class="directory-row" data-quick-view="${prop.id}">
            <span class="nexus-index-num">${prop.indexCode}</span>
            <div>
              <strong style="font-size:18px; display:block;">${prop.name}</strong>
              <span class="overline-text">${prop.location}</span>
            </div>
            <div>
              <span class="chip chip-secondary">${prop.category}</span>
            </div>
            <div class="body-sm-text">
              LT ${prop.landArea}m² / LB ${prop.buildingArea}m² • ${prop.bedrooms}
            </div>
            <div>
              <strong style="font-size:18px; color:var(--color-primary);">${formatRupiah(prop.price)}</strong>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-secondary" data-quick-view="${prop.id}">Inspect</button>
              <button type="button" class="btn btn-primary" data-add-cart="${prop.id}">Reserve</button>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    `;
    return;
  }

  // NEXUS CARD GRID VIEW (Default Editorial Gallery Cards)
  container.innerHTML = `
    <div class="property-grid">
      ${filtered
        .map((prop) => {
          const inWish = state.wishlist.includes(prop.id);
          const inComp = state.compare.includes(prop.id);
          const estKpr = estimateMonthlyKpr(prop.price);

          return `
          <article class="nexus-property-card ${prop.featuredDark ? "featured-dark" : ""}">
            <div>
              <div class="nexus-card-head">
                <span class="nexus-index-num">${prop.indexCode} — ${prop.category}</span>
                <div class="nexus-card-tools">
                  <button type="button" class="mini-action-pill ${inComp ? "active" : ""}" data-toggle-compare="${prop.id}">
                    ${inComp ? "✓ Compare" : "+ Compare"}
                  </button>
                  <button type="button" class="mini-action-pill ${inWish ? "active" : ""}" data-toggle-wish="${prop.id}">
                    ${inWish ? "♥ Saved" : "♡ Save"}
                  </button>
                </div>
              </div>

              <div class="nexus-img-container ${prop.archMask ? "arch-mask" : ""}">
                <img src="${prop.images[0]}" alt="${prop.name}" class="property-img" loading="lazy" />
              </div>

              <div class="property-loc-label">${prop.location}</div>
              <h3 class="property-title">${prop.name}</h3>

              <div class="nexus-specs-row">
                <div class="spec-cell">
                  <span>Land / Build</span>
                  <strong>${prop.landArea} / ${prop.buildingArea}m²</strong>
                </div>
                <div class="spec-cell">
                  <span>Layout</span>
                  <strong>${prop.bedrooms}</strong>
                </div>
                <div class="spec-cell">
                  <span>Est. Yield</span>
                  <strong>+${prop.roiPercent}% / yr</strong>
                </div>
              </div>
            </div>

            <div>
              <div class="nexus-price-row">
                <div>
                  <span class="overline-text" style="display:block; margin-bottom:2px;">DIRECT SHM PRICE</span>
                  <span class="price-main">${formatRupiah(prop.price)}</span>
                  ${
                    prop.oldPrice
                      ? `<span class="price-strike">${formatRupiah(prop.oldPrice)}</span>`
                      : ""
                  }
                </div>
                <span class="overline-text">KPR ~${formatRupiah(estKpr)}/mo</span>
              </div>

              <div class="nexus-card-actions">
                <button type="button" class="btn ${prop.featuredDark ? "btn-ghost-light" : "btn-secondary"}" data-quick-view="${prop.id}">
                  Inspect Card
                </button>
                <button type="button" class="btn btn-primary" data-add-cart="${prop.id}">
                  Add to Cart
                </button>
              </div>
            </div>
          </article>
        `;
        })
        .join("")}
    </div>
  `;
}

function setFilter(newFilter) {
  state.filter = newFilter;
  document.querySelectorAll(".filter-btn").forEach((btn) => {
    const active = btn.getAttribute("data-filter") === newFilter;
    btn.classList.toggle("active", active);
    btn.classList.toggle("btn-primary", active);
    btn.classList.toggle("btn-secondary", !active);
  });
  renderConnectory();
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

  const progress = (h - 6) / 15;
  const cx = Math.round(90 + progress * 620);
  const cy = Math.round(175 - Math.sin(progress * Math.PI) * 125);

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
    orb.setAttribute("fill", "rgba(37, 99, 235, 0.2)");
    titleEl.textContent = `${label} — Morning East Light (Optimal for Living Void & Courtyard)`;
    badgeEl.textContent = `SOLAR ELEVATION: ${15 + (h - 6) * 12}° EAST`;
  } else if (h >= 11 && h <= 15) {
    bgRect.setAttribute("fill", "#FFFFFF");
    orb.setAttribute("fill", "rgba(91, 56, 37, 0.2)");
    titleEl.textContent = `${label} — Solar Zenith (Deep Cantilever Overhangs Shade Interior Glass)`;
    badgeEl.textContent = `SOLAR ELEVATION: 78° ZENITH`;
  } else if (h >= 16 && h <= 18) {
    bgRect.setAttribute("fill", "#FEF3C7");
    orb.setAttribute("fill", "rgba(91, 56, 37, 0.35)");
    titleEl.textContent = `${label} — Golden Hour West (Warm Reflections Across Pool & Teak Deck)`;
    badgeEl.textContent = `SOLAR ELEVATION: 24° WEST`;
  } else {
    bgRect.setAttribute("fill", "#EFF6FF");
    orb.setAttribute("fill", "rgba(17, 24, 39, 0.3)");
    titleEl.textContent = `${label} — Architectural Night Scene (2700K DALI Indirect Lighting Active)`;
    badgeEl.textContent = `NIGHT SCENE: DALI AUTOMATED`;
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

// Smart KPR & 10-Year Yield Atelier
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
  document.getElementById("kprTenorLabel").textContent = `${tenor} Years (${tenor * 12} Months)`;
  document.getElementById("kprMonthlyResult").textContent = `${formatRupiah(monthly)} / mo`;
  document.getElementById("kprLoanPrincipal").textContent = formatRupiah(principal);
  document.getElementById("kprMinIncome").textContent = `${formatRupiah(minIncome)}/mo`;
  document.getElementById("kprRentalYield").textContent = `${formatRupiah(rentalYield)} / yr`;

  const formatShortBio = (val) => `${(val / 1000000000).toFixed(2)}B`;
  document.getElementById("roiValNow").textContent = formatShortBio(price);
  document.getElementById("roiVal3Y").textContent = formatShortBio(price * Math.pow(1.1, 3));
  document.getElementById("roiVal5Y").textContent = formatShortBio(price * Math.pow(1.1, 5));
  document.getElementById("roiVal10Y").textContent = formatShortBio(price * Math.pow(1.1, 10));
}

// Instant Property Valuation Engine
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
    `Fast-Transaction Range: ${formatRupiah(lowRange)} – ${formatRupiah(highRange)} • Direct Commission 1.5%`;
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
      return p ? `<span class="chip chip-secondary">${p.name}</span>` : "";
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
          <th>Specification</th>
          ${items.map((p) => `<th>${p.indexCode} — ${p.name}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Location</strong></td>
          ${items.map((p) => `<td>${p.location}</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Official Price</strong></td>
          ${items.map((p) => `<td style="color:var(--color-primary);"><strong>${formatRupiah(p.price)}</strong></td>`).join("")}
        </tr>
        <tr>
          <td><strong>Price per m² (Build)</strong></td>
          ${items.map((p) => `<td>${formatRupiah(Math.round(p.price / p.buildingArea))} / m²</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Land / Building Area</strong></td>
          ${items.map((p) => `<td>LT ${p.landArea} m² / LB ${p.buildingArea} m²</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Bedrooms & Baths</strong></td>
          ${items.map((p) => `<td>${p.bedrooms} • ${p.bathrooms}</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Projected Annual Yield</strong></td>
          ${items.map((p) => `<td><strong>+${p.roiPercent}% / yr</strong></td>`).join("")}
        </tr>
        <tr>
          <td><strong>Est. Monthly KPR (20% DP)</strong></td>
          ${items.map((p) => `<td>${formatRupiah(estimateMonthlyKpr(p.price))} / mo</td>`).join("")}
        </tr>
        <tr>
          <td><strong>Reserve</strong></td>
          ${items
            .map(
              (p) =>
                `<td><button type="button" class="btn btn-primary btn-full" data-add-cart="${p.id}">Add to Cart</button></td>`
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

function openPropertyDetail(propId) {
  const prop = PROPERTIES.find((p) => p.id === propId);
  if (!prop) return;
  state.activeProperty = prop;

  document.getElementById("detailCategoryChip").textContent = `${prop.indexCode} • ${prop.category}`;
  document.getElementById("detailRoiChip").textContent = `YIELD +${prop.roiPercent}%/YR`;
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
        <img src="${imgUrl}" alt="${prop.name} view ${idx + 1}" />
      </button>
    `
    )
    .join("");

  document.getElementById("detailSpecs").innerHTML = `
    <div>LAND AREA: <strong>${prop.landArea} m²</strong></div>
    <div>BUILDING AREA: <strong>${prop.buildingArea} m²</strong></div>
    <div>BEDROOMS: <strong>${prop.bedrooms}</strong></div>
    <div>BATHROOMS: <strong>${prop.bathrooms}</strong></div>
    <div>CERTIFICATE: <strong>${prop.certificate}</strong></div>
    <div>EST. KPR: <strong>${formatRupiah(estimateMonthlyKpr(prop.price))}/mo</strong></div>
  `;

  const modal = document.getElementById("detailModal");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
}

function addToCart(propId, options = {}) {
  const prop = PROPERTIES.find((p) => p.id === propId);
  if (!prop) return;

  const paymentPlan = options.paymentPlan || "Cash Keras (Preferred Discount)";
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
      <div class="editorial-card" style="text-align: center; padding: 32px;">
        <p class="body-md-text"><strong>Your Reservation Folio is empty.</strong></p>
        <p class="body-sm-text" style="margin-top: 6px;">Select any residence Nexus Card to initiate a reservation or KPR inquiry.</p>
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
            <div style="font-weight:700; font-size:16px;">${item.name} (×${item.qty})</div>
            <div class="body-sm-text" style="opacity:0.7;">${item.location}</div>
            <div class="body-sm-text" style="margin-top:4px;">Plan: <strong>${item.paymentPlan}</strong></div>
            <div class="body-sm-text">Package: <strong>${item.interiorOption}</strong></div>
            <div class="body-sm-text" style="color: var(--color-primary); font-weight: 700; margin-top: 6px;">
              ${formatRupiah(lineTotal)}
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-secondary" data-remove-cart="${idx}">Remove</button>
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

document.addEventListener("DOMContentLoaded", () => {
  renderConnectory();
  updateCartUI();
  updateCompareDock();
  updateKprSimulator();
  updatePropertyValuation();

  // View Mode Switcher (Nexus Cards vs Index List)
  document.getElementById("gridViewBtn").addEventListener("click", () => {
    state.viewMode = "grid";
    document.getElementById("gridViewBtn").classList.add("active");
    document.getElementById("listViewBtn").classList.remove("active");
    renderConnectory();
  });

  document.getElementById("listViewBtn").addEventListener("click", () => {
    state.viewMode = "list";
    document.getElementById("listViewBtn").classList.add("active");
    document.getElementById("gridViewBtn").classList.remove("active");
    renderConnectory();
  });

  // Sun-Path Slider & SVG Rooms
  document.getElementById("sunTimeSlider").addEventListener("input", (e) => {
    updateSunSimulation(e.target.value);
  });

  document.querySelectorAll(".fp-room").forEach((roomEl) => {
    roomEl.addEventListener("click", () => {
      selectFloorplanRoom(roomEl.getAttribute("data-room"));
    });
  });

  // KPR Atelier Controls
  ["kprPriceRange", "kprDpRange", "kprTenorRange", "kprBankSelect"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateKprSimulator);
    document.getElementById(id).addEventListener("change", updateKprSimulator);
  });

  // Instant Valuation Controls
  ["valZone", "valCondition", "valLand", "valBuild"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updatePropertyValuation);
    document.getElementById(id).addEventListener("change", updatePropertyValuation);
  });

  // Publish New Residence Nexus Card
  document.getElementById("sellListingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("sellTitle").value;
    const category = document.getElementById("sellCategory").value;
    const location = document.getElementById("sellLocation").value;
    const price = Number(document.getElementById("sellPrice").value);
    const beds = document.getElementById("sellBeds").value;
    const lt = Number(document.getElementById("sellLT").value);
    const lb = Number(document.getElementById("sellLB").value);

    const nextNum = String(PROPERTIES.length + 1).padStart(2, "0");
    const newProp = {
      id: "prop-user-" + Date.now(),
      indexCode: `No. ${nextNum}`,
      name,
      category,
      location,
      price,
      oldPrice: null,
      availability: "Owner Direct",
      isNew: true,
      isBestSeller: false,
      featuredDark: true,
      archMask: true,
      roiPercent: 11.6,
      landArea: lt,
      buildingArea: lb,
      bedrooms: beds,
      bathrooms: "3 Baths",
      certificate: "SHM Verified",
      description: `Architectural residence ${name} located in ${location} featuring ${lt}m² land area and ${lb}m² building area.`,
      images: [
        "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=85",
        "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1000&q=85"
      ]
    };

    PROPERTIES.unshift(newProp);
    setFilter("all");
    const feedback = document.getElementById("sellFeedback");
    feedback.hidden = false;
    feedback.textContent = `Published! "${name}" is now live as ${newProp.indexCode} in the Connectory.`;
    e.target.reset();
    setTimeout(() => {
      document.getElementById("connectory").scrollIntoView({ behavior: "smooth" });
    }, 500);
  });

  // Filter Pills
  document.getElementById("filterPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;
    setFilter(btn.getAttribute("data-filter"));
  });

  document.getElementById("wishlistFilterBtn").addEventListener("click", () => {
    setFilter("wishlist");
    document.getElementById("connectory").scrollIntoView({ behavior: "smooth" });
  });

  document.querySelectorAll("[data-filter-trigger]").forEach((link) => {
    link.addEventListener("click", () => {
      setFilter(link.getAttribute("data-filter-trigger"));
    });
  });

  document.querySelectorAll("[data-category-select]").forEach((panel) => {
    panel.addEventListener("click", () => {
      setFilter(panel.getAttribute("data-category-select"));
      document.getElementById("connectory").scrollIntoView({ behavior: "smooth" });
    });
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderConnectory();
  });

  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderConnectory();
  });

  document.getElementById("resetFilterBtn").addEventListener("click", resetFilters);

  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("mainNav").classList.toggle("open");
  });

  document.getElementById("openCompareModalBtn").addEventListener("click", openCompareModal);
  document.getElementById("clearCompareBtn").addEventListener("click", () => {
    state.compare = [];
    updateCompareDock();
    renderConnectory();
  });

  // Delegated Clicks
  document.body.addEventListener("click", (e) => {
    const addCartBtn = e.target.closest("[data-add-cart]");
    if (addCartBtn) {
      e.stopPropagation();
      addToCart(addCartBtn.getAttribute("data-add-cart"));
      return;
    }

    const wishBtn = e.target.closest("[data-toggle-wish]");
    if (wishBtn) {
      e.stopPropagation();
      const id = wishBtn.getAttribute("data-toggle-wish");
      const idx = state.wishlist.indexOf(id);
      if (idx > -1) state.wishlist.splice(idx, 1);
      else state.wishlist.push(id);
      renderConnectory();
      return;
    }

    const compBtn = e.target.closest("[data-toggle-compare]");
    if (compBtn) {
      e.stopPropagation();
      const id = compBtn.getAttribute("data-toggle-compare");
      const idx = state.compare.indexOf(id);
      if (idx > -1) {
        state.compare.splice(idx, 1);
      } else if (state.compare.length < 3) {
        state.compare.push(id);
      }
      updateCompareDock();
      renderConnectory();
      return;
    }

    const quickViewBtn = e.target.closest("[data-quick-view]");
    if (quickViewBtn) {
      openPropertyDetail(quickViewBtn.getAttribute("data-quick-view"));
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

  document.getElementById("detailSimKprBtn").addEventListener("click", () => {
    if (!state.activeProperty) return;
    document.getElementById("kprPriceRange").value = state.activeProperty.price;
    updateKprSimulator();
    closeModals();
    document.getElementById("kpr-atelier").scrollIntoView({ behavior: "smooth" });
  });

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

  document.getElementById("viewingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("visitorName").value;
    const unit = document.getElementById("visitorUnit").value;
    const date = document.getElementById("visitorDate").value;
    const feedback = document.getElementById("viewingFeedback");
    feedback.hidden = false;
    feedback.textContent = `Confirmed! Private viewing for "${unit}" on ${date} is scheduled for ${name}.`;
    e.target.reset();
  });

  document.getElementById("checkoutForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const buyerName = document.getElementById("buyerName").value;
    const buyerPhone = document.getElementById("buyerPhone").value;
    const orderCode = "MDY-SPR-" + Math.floor(100000 + Math.random() * 900000);

    const successBox = document.getElementById("checkoutSuccessBox");
    successBox.hidden = false;
    successBox.innerHTML = `
      <span class="chip chip-primary">OFFICIAL SPR ISSUED</span>
      <h4 style="margin: 8px 0;">Reference: ${orderCode}</h4>
      <p class="body-sm-text">
        Thank you, <strong>${buyerName}</strong>. Your reservation dossier has been generated. Our legal concierge will contact <strong>${buyerPhone}</strong> to coordinate site inspection and PPJB signing.
      </p>
    `;
    state.cart = [];
    document.getElementById("cartCount").textContent = "0";
    e.target.reset();
  });

  document.getElementById("signInForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value;
    document.getElementById("accountBtn").textContent = email.split("@")[0];
    closeModals();
  });
});
