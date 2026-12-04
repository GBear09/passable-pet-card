/**
 * Passable Pet Card
 * Version: 1.3.0
 * GitHub: https://github.com/GBear09/passable-pet-card
 * Description: A sleek, comprehensive Home Assistant dashboard card for Fi smart dog collars (TryFi)
 * with real-time activity tracking, collar LED controls, lost mode emergency trigger, and native visual UI editor.
 */

const CARD_VERSION = "1.3.0";

console.info(
  `%c PASSABLE-PET-CARD %c v${CARD_VERSION} `,
  "color: white; background: #ff9800; font-weight: bold; padding: 2px 6px; border-radius: 4px 0 0 4px;",
  "color: #ff9800; background: #fff3e0; font-weight: bold; padding: 2px 6px; border-radius: 0 4px 4px 0;"
);

// Register card in Home Assistant custom card registry
window.customCards = window.customCards || [];
window.customCards.push({
  type: "passable-pet-card",
  name: "Passable Pet Card",
  description: "A sleek, comprehensive dashboard card for Fi smart dog collars (TryFi) with activity tracking, collar LED controls, lost mode emergency trigger, and visual UI editor.",
  preview: true,
  documentationURL: "https://github.com/GBear09/passable-pet-card",
});

const LitElement = Object.getPrototypeOf(
  customElements.get("ha-panel-lovelace") ||
    customElements.get("hui-entities-card") ||
    customElements.get("hui-masonry-view") ||
    customElements.get("hc-main")
);
const html = LitElement.prototype.html;
const css = LitElement.prototype.css;

// Predefined LED Colors for the Fi Collar
const COLLAR_COLORS = [
  { name: "White", rgb: [255, 255, 255], hex: "#FFFFFF" },
  { name: "Fi Yellow", rgb: [255, 214, 0], hex: "#FFD600" },
  { name: "Fi Blue", rgb: [33, 150, 243], hex: "#2196F3" },
  { name: "Red", rgb: [244, 67, 54], hex: "#F44336" },
  { name: "Green", rgb: [76, 175, 80], hex: "#4CAF50" },
  { name: "Purple", rgb: [156, 39, 176], hex: "#9C27B0" },
  { name: "Orange", rgb: [255, 152, 0], hex: "#FF9800" },
  { name: "Cyan", rgb: [0, 188, 212], hex: "#00BCD4" },
  { name: "Pink", rgb: [233, 30, 99], hex: "#E91E63" }
];

// Helper: Format Number with commas
function formatNumber(num) {
  if (num === null || num === undefined || isNaN(num)) return "--";
  return Math.round(Number(num)).toLocaleString();
}

// Helper: Format minutes into "Xh Ym"
function formatMinutes(minutes) {
  if (minutes === null || minutes === undefined || isNaN(minutes)) return "--";
  const total = Math.round(Number(minutes));
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

// Helper: Clean Activity Type
function formatActivityType(raw) {
  if (!raw) return "Unknown";
  return raw
    .replace(/^Ongoing/i, "")
    .replace(/([A-Z])/g, " $1")
    .trim();
}

// Helper: Clean Connection Name
function formatConnection(raw) {
  if (!raw) return "Unknown";
  if (raw.toLowerCase().includes("cellular")) return "Cellular";
  if (raw.toLowerCase().includes("base")) return "Fi Base";
  if (raw.toLowerCase().includes("bluetooth")) return "Phone Bluetooth";
  return raw.replace(/^ConnectedTo/i, "").replace(/([A-Z])/g, " $1").trim();
}
class PassablePetCard extends LitElement {
  static get properties() {
    return {
      hass: {},
      config: {},
      _currentView: { type: String }, // 'overview', 'activity', 'wellness', 'location'
      _animDirection: { type: String },
      _toastMsg: { type: String },
      _selectedTimeframe: { type: String }, // 'daily', 'weekly', 'monthly'
      _showColorPicker: { type: Boolean },
      _confirmModal: { type: Object },
    };
  }

  constructor() {
    super();
    this._currentView = "overview";
    this._animDirection = "none";
    this._toastMsg = null;
    this._selectedTimeframe = "daily";
    this._showColorPicker = false;
    this._confirmModal = null;
    this._touchStartX = null;
    this._touchStartY = null;
    this._onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        if (this._confirmModal) {
          this._closeModal();
        } else if (this._showColorPicker && this.config?.detail_mode === "popup") {
          this._showColorPicker = false;
        }
      }
    };
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("keydown", this._onKeyDown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this._onKeyDown);
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const detailMode = config.detail_mode === "popup" ? "popup" : "expand";
    this.config = {
      title: config.title || config.name || "",
      subtitle: config.subtitle || "",
      step_goal: parseInt(config.step_goal) || 15000,
      distance_unit: config.distance_unit || "auto", // 'auto', 'km', 'mi'
      icon: config.icon || "mdi:paw",
      image: config.image || "",
      prefix: config.prefix || "",
      entity: config.entity || config.tracker || "",
      ...config,
      detail_mode: detailMode,
    };
    if (detailMode === "popup") {
      this._showColorPicker = false;
    }
  }

  getCardSize() {
    return 7;
  }

  getGridOptions() {
    return {
      columns: 12,
      min_columns: 6,
      rows: "auto",
      min_rows: 2,
    };
  }

  static getConfigElement() {
    return document.createElement("passable-pet-card-editor");
  }

  static getStubConfig(hass) {
    let defaultEntity = "";
    if (hass && hass.states) {
      for (const eid of Object.keys(hass.states)) {
        if (eid.startsWith("device_tracker.") && (eid.includes("hudson") || eid.includes("collar") || eid.endsWith("_tracker"))) {
          defaultEntity = eid;
          break;
        }
      }
    }
    return {
      title: "Hudson",
      subtitle: "Golden Retriever",
      entity: defaultEntity || "device_tracker.hudson_tracker",
      step_goal: 15000,
      distance_unit: "auto",
      detail_mode: "expand",
    };
  }

  // --- AUTO-DISCOVERY SYSTEM ---
  _discoverEntities() {
    if (!this.hass || !this.hass.states) return {};
    const cfg = this.config || {};
    const allStates = Object.keys(this.hass.states);

    // 1. Determine Pet Prefix Candidates
    const prefixes = new Set();
    if (cfg.prefix) prefixes.add(cfg.prefix.toLowerCase());

    const primary = cfg.entity || cfg.tracker || "";
    if (primary) {
      const objId = primary.split(".")[1] || "";
      const baseName = objId.replace(/_tracker$/, "").replace(/_collar.*$/, "");
      if (baseName) prefixes.add(baseName.toLowerCase());
    }

    // Infer from Title (e.g. "Hudson" -> "hudson")
    if (cfg.title && typeof cfg.title === "string") {
      const cleanTitle = cfg.title.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (cleanTitle && cleanTitle !== "my dog" && cleanTitle !== "my pet" && cleanTitle !== "pet") {
        prefixes.add(cleanTitle);
      }
    }

    // Auto-scan states for unique TryFi collar entities (collar_battery_level, collar_light, lost_mode, tracker)
    for (const entityId of allStates) {
      if (entityId.startsWith("sensor.") && entityId.includes("_collar_battery_level")) {
        const p = entityId.replace("sensor.", "").replace(/_collar_battery_level$/, "");
        if (p) prefixes.add(p.toLowerCase());
      } else if (entityId.startsWith("light.") && entityId.includes("_collar_light")) {
        const p = entityId.replace("light.", "").replace(/_collar_light$/, "");
        if (p) prefixes.add(p.toLowerCase());
      } else if (entityId.startsWith("select.") && entityId.includes("_lost_mode")) {
        const p = entityId.replace("select.", "").replace(/_lost_mode$/, "");
        if (p) prefixes.add(p.toLowerCase());
      } else if (entityId.startsWith("device_tracker.") && entityId.endsWith("_tracker")) {
        const stateObj = this.hass.states[entityId];
        if (stateObj?.attributes?.entity_picture?.includes("tryfi.com") || stateObj?.attributes?.tracking_type === "position") {
          const p = entityId.replace("device_tracker.", "").replace(/_tracker$/, "");
          if (p && !p.startsWith("nmap_")) prefixes.add(p.toLowerCase());
        }
      }
    }

    const pList = Array.from(prefixes);

    const findEntity = (domain, suffixPatterns, manualKey) => {
      if (cfg[manualKey] && this.hass.states[cfg[manualKey]]) {
        return cfg[manualKey];
      }
      for (const p of pList) {
        for (const s of suffixPatterns) {
          const candidate = `${domain}.${p}_${s}`;
          if (this.hass.states[candidate]) return candidate;
        }
      }
      return null;
    };

    // Bases discovery: Look for online sensors created by TryFi integration
    const baseEntities = [];
    if (cfg.bases && Array.isArray(cfg.bases)) {
      baseEntities.push(...cfg.bases);
    } else {
      for (const entityId of allStates) {
        if (entityId.startsWith("sensor.")) {
          const stateObj = this.hass.states[entityId];
          if (stateObj?.attributes?.icon === "mdi:wifi" && (stateObj.state === "Online" || stateObj.state === "Offline")) {
            baseEntities.push(entityId);
          }
        }
      }
    }

    return {
      tracker: findEntity("device_tracker", ["tracker"], "tracker") || primary,
      battery: findEntity("sensor", ["collar_battery_level", "battery_level", "battery"], "battery"),
      charging: findEntity("binary_sensor", ["collar_battery_charging", "battery_charging", "charging"], "charging"),
      light: findEntity("light", ["collar_light", "light"], "light"),
      lost_mode: findEntity("select", ["lost_mode"], "lost_mode"),
      activity_type: findEntity("sensor", ["activity_type"], "activity_type"),
      place_name: findEntity("sensor", ["current_place_name", "place_name"], "place_name"),
      place_address: findEntity("sensor", ["current_place_address", "place_address"], "place_address"),
      connected_to: findEntity("sensor", ["connected_to"], "connected_to"),
      daily_steps: findEntity("sensor", ["daily_steps"], "daily_steps"),
      weekly_steps: findEntity("sensor", ["weekly_steps"], "weekly_steps"),
      monthly_steps: findEntity("sensor", ["monthly_steps"], "monthly_steps"),
      daily_distance: findEntity("sensor", ["daily_distance"], "daily_distance"),
      weekly_distance: findEntity("sensor", ["weekly_distance"], "weekly_distance"),
      monthly_distance: findEntity("sensor", ["monthly_distance"], "monthly_distance"),
      daily_sleep: findEntity("sensor", ["daily_sleep"], "daily_sleep"),
      weekly_sleep: findEntity("sensor", ["weekly_sleep"], "weekly_sleep"),
      monthly_sleep: findEntity("sensor", ["monthly_sleep"], "monthly_sleep"),
      daily_nap: findEntity("sensor", ["daily_nap"], "daily_nap"),
      weekly_nap: findEntity("sensor", ["weekly_nap"], "weekly_nap"),
      monthly_nap: findEntity("sensor", ["monthly_nap"], "monthly_nap"),
      bases: baseEntities,
      detectedPrefix: pList[0] || "",
    };
  }
  // --- ACTIONS & SERVICES ---
  _showToast(msg) {
    this._toastMsg = msg;
    if (this._toastTimeout) clearTimeout(this._toastTimeout);
    this._toastTimeout = setTimeout(() => {
      this._toastMsg = null;
      this.requestUpdate();
    }, 3000);
    this.requestUpdate();
  }

  _moreInfo(entityId) {
    if (!entityId) return;
    const ev = new CustomEvent("hass-more-info", {
      detail: { entityId },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(ev);
  }

  _toggleCollarLight(lightEntity) {
    if (!lightEntity || !this.hass) return;
    const isCurrentlyOn = this.hass.states[lightEntity]?.state === "on";
    this.hass.callService("light", "toggle", { entity_id: lightEntity });
    this._showToast(`Collar light turned ${isCurrentlyOn ? "OFF" : "ON"}`);
  }

  _setCollarColor(lightEntity, rgbColor, colorName) {
    if (!lightEntity || !this.hass) return;
    this.hass.callService("light", "turn_on", {
      entity_id: lightEntity,
      rgb_color: rgbColor,
    });
    this._showToast(`Collar LED set to ${colorName}`);
    this._showColorPicker = false;
  }

  _toggleColorPicker() {
    if (this.config?.detail_mode === "popup") {
      this._confirmModal = null;
    }
    this._showColorPicker = !this._showColorPicker;
  }

  _promptLostMode(lostModeEntity, currentStatus) {
    this._showColorPicker = false;
    const isLost = currentStatus?.toLowerCase() === "lost";
    this._confirmModal = {
      entity: lostModeEntity,
      action: isLost ? "Safe" : "Lost",
      title: isLost ? "Deactivate Lost Dog Mode?" : "ACTIVATE LOST DOG MODE?",
      message: isLost
        ? "Return Hudson to normal Safe tracking mode and turn off emergency collar beacon."
        : "⚠️ This enables high-frequency live GPS tracking and pulses the collar LED light to locate your pet immediately. Collar battery consumption will increase significantly.",
      confirmText: isLost ? "Set to Safe" : "ACTIVATE LOST MODE",
      confirmColor: isLost ? "var(--primary-color)" : "var(--error-color, #f44336)",
    };
    this.requestUpdate();
  }

  _executeLostMode() {
    if (!this._confirmModal || !this.hass) return;
    const { entity, action } = this._confirmModal;
    this.hass.callService("select", "select_option", {
      entity_id: entity,
      option: action,
    });
    this._showToast(`Dog status set to: ${action}`);
    this._confirmModal = null;
    this.requestUpdate();
  }

  _closeModal() {
    this._confirmModal = null;
    this.requestUpdate();
  }

  _navigate(view) {
    if (this._currentView === view) return;
    const views = ["overview", "activity", "wellness", "location"];
    const curIdx = views.indexOf(this._currentView);
    const newIdx = views.indexOf(view);
    this._animDirection = newIdx > curIdx ? "slide-left" : "slide-right";
    this._currentView = view;
    this._showColorPicker = false;
    this.requestUpdate();
  }

  _handleTouchStart(e) {
    this._touchStartX = e.touches[0].clientX;
    this._touchStartY = e.touches[0].clientY;
  }

  _handleTouchEnd(e) {
    if (this._touchStartX === null || this._touchStartY === null) return;
    const diffX = this._touchStartX - e.changedTouches[0].clientX;
    const diffY = this._touchStartY - e.changedTouches[0].clientY;
    this._touchStartX = null;
    this._touchStartY = null;

    if (Math.abs(diffX) > 60 && Math.abs(diffY) < 50) {
      const views = ["overview", "activity", "wellness", "location"];
      const curIdx = views.indexOf(this._currentView);
      if (diffX > 0 && curIdx < views.length - 1) {
        this._navigate(views[curIdx + 1]);
      } else if (diffX < 0 && curIdx > 0) {
        this._navigate(views[curIdx - 1]);
      }
    }
  }

  // --- DISTANCE FORMATTER ---
  _formatDistanceVal(val, origUnit = "km") {
    if (val === null || val === undefined || isNaN(val)) return "--";
    const num = parseFloat(val);
    const targetUnit = this.config.distance_unit;

    if (targetUnit === "mi" && origUnit === "km") {
      const mi = num * 0.621371;
      return `${mi.toFixed(2)} mi`;
    }
    if (targetUnit === "km" && origUnit === "mi") {
      const km = num * 1.60934;
      return `${km.toFixed(2)} km`;
    }
    return `${num.toFixed(2)} ${origUnit || "km"}`;
  }
  // --- MAIN RENDER METHOD ---
  render() {
    if (!this.hass) return html``;

    const entities = this._discoverEntities();
    const trackerObj = entities.tracker ? this.hass.states[entities.tracker] : null;
    const batteryObj = entities.battery ? this.hass.states[entities.battery] : null;
    const chargingObj = entities.charging ? this.hass.states[entities.charging] : null;
    const lostModeObj = entities.lost_mode ? this.hass.states[entities.lost_mode] : null;
    const lightObj = entities.light ? this.hass.states[entities.light] : null;

    // Battery & Charging State
    const batteryLevel = batteryObj ? parseInt(batteryObj.state, 10) : (trackerObj?.attributes?.battery_level ?? null);
    const isCharging = chargingObj ? chargingObj.state === "on" : false;

    // Lost Mode
    const isLost = lostModeObj ? lostModeObj.state?.toLowerCase() === "lost" : false;

    // Pet Names & Details
    let petTitle = this.config.title;
    if (!petTitle) {
      if (trackerObj?.attributes?.friendly_name) {
        petTitle = trackerObj.attributes.friendly_name.replace(/Tracker$/i, "").trim();
      } else if (entities.detectedPrefix) {
        petTitle = entities.detectedPrefix.charAt(0).toUpperCase() + entities.detectedPrefix.slice(1);
      } else {
        petTitle = "My Dog";
      }
    }

    let petSubtitle = this.config.subtitle;
    if (!petSubtitle) {
      petSubtitle = isLost ? "LOST PET BEACON ACTIVE" : "Fi Smart Collar";
    }

    // Status Chip Text & Class
    let chipText = "AT HOME";
    let chipClass = "home";
    if (isLost) {
      chipText = "LOST MODE";
      chipClass = "lost";
    } else if (isCharging) {
      chipText = "CHARGING";
      chipClass = "charging";
    } else if (trackerObj) {
      if (trackerObj.state === "home") {
        chipText = "AT HOME";
        chipClass = "home";
      } else if (trackerObj.state === "not_home" || trackerObj.state === "away") {
        chipText = "AWAY";
        chipClass = "away";
      } else {
        chipText = trackerObj.state.toUpperCase();
        chipClass = "zone";
      }
    }

    // Select view content
    let content;
    switch (this._currentView) {
      case "activity":
        content = this._renderActivityView(entities);
        break;
      case "wellness":
        content = this._renderWellnessView(entities);
        break;
      case "location":
        content = this._renderLocationView(entities, trackerObj, isLost);
        break;
      case "overview":
      default:
        content = this._renderOverviewView(entities, trackerObj, batteryLevel, isCharging, isLost, lightObj);
        break;
    }

    return html`
      <ha-card
        class="${isLost ? "is-lost" : ""}"
        @touchstart=${this._handleTouchStart}
        @touchend=${this._handleTouchEnd}
      >
        <!-- TOAST NOTIFICATION -->
        <div class="toast ${this._toastMsg ? "show" : ""}">
          <ha-icon icon="mdi:check-circle"></ha-icon>
          <span>${this._toastMsg}</span>
        </div>

        <!-- CARD HEADER -->
        <div class="header">
          <div class="header-left">
            <h1 class="title">
              <ha-icon icon="${this.config.icon || "mdi:paw"}" class="title-icon"></ha-icon>
              ${petTitle}
            </h1>
            <p class="subtitle">${petSubtitle}</p>
          </div>
          <div class="header-right">
            <div class="status-chip ${chipClass}">
              ${isLost ? html`<ha-icon icon="mdi:alert" class="alert-icon"></ha-icon>` : ""}
              ${chipText}
            </div>
          </div>
        </div>

        <!-- EXPANDING PILLS NAVIGATION BAR -->
        <div class="nav-bar">
          <div
            class="nav-item ${this._currentView === "overview" ? "active" : ""}"
            @click=${() => this._navigate("overview")}
          >
            <ha-ripple></ha-ripple>
            <ha-icon icon="mdi:paw"></ha-icon>
            <span>Overview</span>
          </div>
          <div
            class="nav-item ${this._currentView === "activity" ? "active" : ""}"
            @click=${() => this._navigate("activity")}
          >
            <ha-ripple></ha-ripple>
            <ha-icon icon="mdi:run-fast"></ha-icon>
            <span>Activity</span>
          </div>
          <div
            class="nav-item ${this._currentView === "wellness" ? "active" : ""}"
            @click=${() => this._navigate("wellness")}
          >
            <ha-ripple></ha-ripple>
            <ha-icon icon="mdi:weather-night"></ha-icon>
            <span>Wellness</span>
          </div>
          <div
            class="nav-item ${this._currentView === "location" ? "active" : ""}"
            @click=${() => this._navigate("location")}
          >
            <ha-ripple></ha-ripple>
            <ha-icon icon="mdi:crosshairs-gps"></ha-icon>
            <span>Location</span>
          </div>
        </div>

        <!-- VIEW CONTAINER -->
        <div class="card-content">
          ${content}
        </div>

        <!-- CONFIRMATION MODAL (LOST MODE) -->
        ${this._confirmModal ? this._renderConfirmModal() : ""}

        <!-- COLLAR COLOR SWATCHES POPUP (POPUP MODE) -->
        ${this.config?.detail_mode === "popup" && this._showColorPicker && !this._confirmModal && entities.light
          ? this._renderColorPickerModal(entities.light)
          : ""}
      </ha-card>
    `;
  }

  // --- VIEW 1: OVERVIEW ---
  _renderOverviewView(entities, trackerObj, batteryLevel, isCharging, isLost, lightObj) {
    const avatarUrl = this.config.image || trackerObj?.attributes?.entity_picture || "";
    const placeName = entities.place_name ? this.hass.states[entities.place_name]?.state : "Home";
    const placeAddress = entities.place_address ? this.hass.states[entities.place_address]?.state : "";
    const activityRaw = entities.activity_type ? this.hass.states[entities.activity_type]?.state : "Resting";
    const activityClean = formatActivityType(activityRaw);
    const connectedRaw = entities.connected_to ? this.hass.states[entities.connected_to]?.state : "Cellular";
    const connectedClean = formatConnection(connectedRaw);

    // Battery Gauge Geometry (matching passable vehicle card style)
    const radius = 36;
    const circumference = 2 * Math.PI * radius;
    const batVal = batteryLevel !== null ? batteryLevel : 100;
    const offset = circumference - (Math.min(Math.max(batVal, 0), 100) / 100) * circumference;

    let batColor = "#4CAF50";
    if (batVal <= 20) batColor = "#F44336";
    else if (batVal <= 40) batColor = "#FF9800";

    // Telemetry Values for 2x2 grid
    const stepsVal = entities.daily_steps ? this.hass.states[entities.daily_steps]?.state : null;
    const distState = entities.daily_distance ? this.hass.states[entities.daily_distance] : null;
    const distVal = distState ? this._formatDistanceVal(distState.state, distState.attributes?.unit_of_measurement) : "--";
    const sleepVal = entities.daily_sleep ? formatMinutes(this.hass.states[entities.daily_sleep]?.state) : "--";
    const napVal = entities.daily_nap ? formatMinutes(this.hass.states[entities.daily_nap]?.state) : "--";

    // Collar Light Details
    const isLightOn = lightObj ? lightObj.state === "on" : false;
    const lightRgb = lightObj?.attributes?.rgb_color || [255, 255, 255];
    const lightColorHex = isLightOn ? `rgb(${lightRgb.join(",")})` : "var(--secondary-text-color)";

    return html`
      <div class="view-container overview ${this._animDirection}">
        <!-- HERO SECTION: AVATAR & BATTERY RING -->
        <div class="hero-container">
          <div class="avatar-wrapper ${isLost ? "lost-glow" : ""}">
            ${avatarUrl
              ? html`<img src="${avatarUrl}" alt="Pet Avatar" class="pet-avatar" />`
              : html`<div class="avatar-fallback"><ha-icon icon="mdi:dog-side"></ha-icon></div>`}

            <!-- Battery Ring Overlay -->
            <div
              class="battery-ring-container"
              @click=${() => this._moreInfo(entities.battery)}
              title="Collar Battery: ${batVal}%${isCharging ? ' (Charging)' : ''}"
            >
              <svg class="battery-ring" viewBox="0 0 100 100">
                <circle class="ring-bg" cx="50" cy="50" r="${radius}" />
                <circle
                  class="ring-progress"
                  cx="50"
                  cy="50"
                  r="${radius}"
                  style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${offset}; stroke: ${batColor};"
                />
              </svg>
              <div class="battery-ring-content">
                ${isCharging
                  ? html`<ha-icon icon="mdi:lightning-bolt" class="charge-bolt"></ha-icon>`
                  : html`<span class="ring-val">${batVal}%</span>`}
              </div>
            </div>

            <!-- Activity Badge (Top-Left) -->
            <div class="badge-pill top-left" @click=${() => this._moreInfo(entities.activity_type)}>
              <ha-icon icon="${activityClean.includes("Rest") ? "mdi:sleep" : "mdi:walk"}"></ha-icon>
              <span>${activityClean}</span>
            </div>

            <!-- Connection Badge (Top-Right) -->
            <div class="badge-pill top-right" @click=${() => this._moreInfo(entities.connected_to)}>
              <ha-icon icon="${connectedClean.includes("Base") ? "mdi:wifi" : "mdi:signal-cellular-3"}"></ha-icon>
              <span>${connectedClean}</span>
            </div>
          </div>

          <!-- PLACE & ADDRESS BANNER -->
          <div class="place-banner" @click=${() => this._moreInfo(entities.tracker)}>
            <ha-ripple></ha-ripple>
            <ha-icon icon="mdi:map-marker-radius" class="place-icon"></ha-icon>
            <div class="place-info">
              <span class="place-title">${placeName}</span>
              ${placeAddress ? html`<span class="place-address">${placeAddress}</span>` : ""}
            </div>
          </div>
        </div>

        <!-- ACTIONABLE COLLAR CONTROLS -->
        <div class="action-controls-row">
          <!-- Collar Light Toggle & Swatches -->
          <div class="control-card light-control ${isLightOn ? "active" : ""}">
            <div class="control-main" @click=${() => this._toggleCollarLight(entities.light)}>
              <ha-ripple></ha-ripple>
              <div class="led-bulb-indicator" style="background: ${lightColorHex}; box-shadow: ${isLightOn ? `0 0 12px ${lightColorHex}` : 'none'}"></div>
              <div class="control-text">
                <span class="control-label">Collar Light</span>
                <span class="control-status">${isLightOn ? "ON" : "OFF"}</span>
              </div>
            </div>
            ${entities.light
              ? html`
                  <div
                    class="color-palette-btn"
                    @click=${() => this._toggleColorPicker()}
                    title="Change Collar Light Color"
                  >
                    <ha-ripple></ha-ripple>
                    <ha-icon icon="mdi:palette-outline"></ha-icon>
                  </div>
                `
              : ""}
          </div>

          <!-- Lost Dog Mode Trigger -->
          <div
            class="control-card lost-control ${isLost ? "is-lost-active" : ""}"
            @click=${() => this._promptLostMode(entities.lost_mode, isLost ? "Lost" : "Safe")}
          >
            <ha-ripple></ha-ripple>
            <ha-icon icon="${isLost ? "mdi:alert-decagram" : "mdi:shield-check"}" class="control-icon"></ha-icon>
            <div class="control-text">
              <span class="control-label">${isLost ? "LOST MODE ACTIVE" : "Safety Status"}</span>
              <span class="control-status ${isLost ? "status-danger" : ""}">${isLost ? "TAP TO RESOLVE" : "SAFE"}</span>
            </div>
          </div>
        </div>

        <!-- COLLAR COLOR SWATCHES DRAWER -->
        ${this._showColorPicker && entities.light && this.config?.detail_mode !== "popup"
          ? html`
              <div class="color-drawer">
                <div class="drawer-title">Choose Collar LED Color:</div>
                <div class="swatch-grid">
                  ${COLLAR_COLORS.map(
                    (c) => html`
                      <div
                        class="color-swatch"
                        style="background-color: ${c.hex}"
                        title="${c.name}"
                        @click=${() => this._setCollarColor(entities.light, c.rgb, c.name)}
                      ></div>
                    `
                  )}
                </div>
              </div>
            `
          : ""}

        <!-- QUICK STATS 2x2 GRID -->
        <div class="stats-grid">
          <div class="stat-tile" @click=${() => this._moreInfo(entities.daily_steps)}>
            <div class="stat-icon-wrapper steps-bg">
              <ha-icon icon="mdi:paw"></ha-icon>
            </div>
            <div class="stat-data">
              <span class="stat-val">${formatNumber(stepsVal)}</span>
              <span class="stat-label">Daily Steps</span>
            </div>
          </div>

          <div class="stat-tile" @click=${() => this._moreInfo(entities.daily_distance)}>
            <div class="stat-icon-wrapper dist-bg">
              <ha-icon icon="mdi:map-marker-distance"></ha-icon>
            </div>
            <div class="stat-data">
              <span class="stat-val">${distVal}</span>
              <span class="stat-label">Daily Distance</span>
            </div>
          </div>

          <div class="stat-tile" @click=${() => this._moreInfo(entities.daily_sleep)}>
            <div class="stat-icon-wrapper sleep-bg">
              <ha-icon icon="mdi:weather-night"></ha-icon>
            </div>
            <div class="stat-data">
              <span class="stat-val">${sleepVal}</span>
              <span class="stat-label">Deep Sleep</span>
            </div>
          </div>

          <div class="stat-tile" @click=${() => this._moreInfo(entities.daily_nap)}>
            <div class="stat-icon-wrapper nap-bg">
              <ha-icon icon="mdi:sleep"></ha-icon>
            </div>
            <div class="stat-data">
              <span class="stat-val">${napVal}</span>
              <span class="stat-label">Naps & Rest</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }
  // --- VIEW 2: ACTIVITY ---
  _renderActivityView(entities) {
    const tf = this._selectedTimeframe;
    const goal = this.config.step_goal || 15000;

    let stepsEntity = entities.daily_steps;
    let distEntity = entities.daily_distance;

    if (tf === "weekly") {
      stepsEntity = entities.weekly_steps;
      distEntity = entities.weekly_distance;
    } else if (tf === "monthly") {
      stepsEntity = entities.monthly_steps;
      distEntity = entities.monthly_distance;
    }

    const rawSteps = stepsEntity ? parseFloat(this.hass.states[stepsEntity]?.state) || 0 : 0;
    const distState = distEntity ? this.hass.states[distEntity] : null;
    const distDisplay = distState ? this._formatDistanceVal(distState.state, distState.attributes?.unit_of_measurement) : "--";

    // Progress calculations
    const effectiveGoal = tf === "weekly" ? goal * 7 : tf === "monthly" ? goal * 30 : goal;
    const pct = Math.min(Math.round((rawSteps / effectiveGoal) * 100), 100);
    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;
    const isGoalAchieved = rawSteps >= effectiveGoal;

    return html`
      <div class="view-container activity ${this._animDirection}">
        <!-- TIMEFRAME SELECTOR -->
        <div class="segmented-control">
          <div
            class="segment ${tf === "daily" ? "active" : ""}"
            @click=${() => { this._selectedTimeframe = "daily"; this.requestUpdate(); }}
          >
            <ha-ripple></ha-ripple>
            Today
          </div>
          <div
            class="segment ${tf === "weekly" ? "active" : ""}"
            @click=${() => { this._selectedTimeframe = "weekly"; this.requestUpdate(); }}
          >
            <ha-ripple></ha-ripple>
            Week
          </div>
          <div
            class="segment ${tf === "monthly" ? "active" : ""}"
            @click=${() => { this._selectedTimeframe = "monthly"; this.requestUpdate(); }}
          >
            <ha-ripple></ha-ripple>
            Month
          </div>
        </div>

        <!-- CENTRAL STEP GOAL RING -->
        <div class="goal-ring-card">
          <div class="goal-ring-wrapper">
            <svg class="goal-svg" viewBox="0 0 140 140">
              <circle class="goal-ring-bg" cx="70" cy="70" r="${radius}" />
              <circle
                class="goal-ring-bar"
                cx="70"
                cy="70"
                r="${radius}"
                style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${offset}; stroke: ${isGoalAchieved ? '#4CAF50' : 'var(--primary-color)'};"
              />
            </svg>
            <div class="goal-center-text">
              <span class="goal-steps-val">${formatNumber(rawSteps)}</span>
              <span class="goal-steps-unit">steps</span>
              <span class="goal-pct-chip ${isGoalAchieved ? "goal-met" : ""}">${pct}% of goal</span>
            </div>
          </div>

          <div class="goal-stats-row">
            <div class="goal-substat">
              <span class="substat-label">Target Goal</span>
              <span class="substat-val">${formatNumber(effectiveGoal)}</span>
            </div>
            <div class="goal-substat">
              <span class="substat-label">Distance Walked</span>
              <span class="substat-val">${distDisplay}</span>
            </div>
          </div>
        </div>

        <!-- ALL PERIODS COMPARISON TABLE -->
        <div class="card-section-title">Activity Breakdown</div>
        <div class="metrics-row-container">
          <div class="metric-summary-card" @click=${() => this._moreInfo(entities.daily_steps)}>
            <span class="metric-tag">Today</span>
            <span class="metric-main">${formatNumber(entities.daily_steps ? this.hass.states[entities.daily_steps]?.state : null)}</span>
            <span class="metric-sub">${entities.daily_distance ? this._formatDistanceVal(this.hass.states[entities.daily_distance]?.state) : "--"}</span>
          </div>
          <div class="metric-summary-card" @click=${() => this._moreInfo(entities.weekly_steps)}>
            <span class="metric-tag">7-Day</span>
            <span class="metric-main">${formatNumber(entities.weekly_steps ? this.hass.states[entities.weekly_steps]?.state : null)}</span>
            <span class="metric-sub">${entities.weekly_distance ? this._formatDistanceVal(this.hass.states[entities.weekly_distance]?.state) : "--"}</span>
          </div>
          <div class="metric-summary-card" @click=${() => this._moreInfo(entities.monthly_steps)}>
            <span class="metric-tag">30-Day</span>
            <span class="metric-main">${formatNumber(entities.monthly_steps ? this.hass.states[entities.monthly_steps]?.state : null)}</span>
            <span class="metric-sub">${entities.monthly_distance ? this._formatDistanceVal(this.hass.states[entities.monthly_distance]?.state) : "--"}</span>
          </div>
        </div>
      </div>
    `;
  }

  // --- VIEW 3: WELLNESS ---
  _renderWellnessView(entities) {
    const dailySleepMin = entities.daily_sleep ? parseFloat(this.hass.states[entities.daily_sleep]?.state) || 0 : 0;
    const dailyNapMin = entities.daily_nap ? parseFloat(this.hass.states[entities.daily_nap]?.state) || 0 : 0;
    const totalRestMin = dailySleepMin + dailyNapMin;

    const weeklySleepMin = entities.weekly_sleep ? parseFloat(this.hass.states[entities.weekly_sleep]?.state) || 0 : 0;
    const weeklyNapMin = entities.weekly_nap ? parseFloat(this.hass.states[entities.weekly_nap]?.state) || 0 : 0;

    const monthlySleepMin = entities.monthly_sleep ? parseFloat(this.hass.states[entities.monthly_sleep]?.state) || 0 : 0;
    const monthlyNapMin = entities.monthly_nap ? parseFloat(this.hass.states[entities.monthly_nap]?.state) || 0 : 0;

    // Proportions
    const deepSleepPct = totalRestMin > 0 ? Math.round((dailySleepMin / totalRestMin) * 100) : 50;
    const napPct = 100 - deepSleepPct;

    // Daily % of 24 hours spent resting
    const dayTotalMin = 24 * 60;
    const restPctOfDay = Math.min(Math.round((totalRestMin / dayTotalMin) * 100), 100);

    return html`
      <div class="view-container wellness ${this._animDirection}">
        <!-- REST HERO SUMMARY -->
        <div class="wellness-hero-card">
          <div class="wellness-hero-left">
            <div class="wellness-icon-ring">
              <ha-icon icon="mdi:weather-night"></ha-icon>
            </div>
            <div>
              <div class="wellness-title">Total Rest Today</div>
              <div class="wellness-hero-val">${formatMinutes(totalRestMin)}</div>
            </div>
          </div>
          <div class="wellness-badge">
            ${restPctOfDay}% of day
          </div>
        </div>

        <!-- SLEEP VS NAP DUAL BAR -->
        <div class="sleep-ratio-card">
          <div class="ratio-header">
            <span>Sleep Architecture</span>
            <span class="ratio-sub">${deepSleepPct}% Deep / ${napPct}% Naps</span>
          </div>
          <div class="dual-progress-bar">
            <div class="bar-segment deep-sleep" style="width: ${deepSleepPct}%" title="Deep Sleep: ${deepSleepPct}%"></div>
            <div class="bar-segment nap-sleep" style="width: ${napPct}%" title="Naps: ${napPct}%"></div>
          </div>
          <div class="ratio-legend">
            <div class="legend-item">
              <span class="dot deep-dot"></span>
              <span>Deep Sleep (${formatMinutes(dailySleepMin)})</span>
            </div>
            <div class="legend-item">
              <span class="dot nap-dot"></span>
              <span>Naps (${formatMinutes(dailyNapMin)})</span>
            </div>
          </div>
        </div>

        <!-- HISTORICAL REST BREAKDOWN -->
        <div class="card-section-title">Rest History</div>
        <div class="wellness-history-grid">
          <div class="history-card" @click=${() => this._moreInfo(entities.daily_sleep)}>
            <span class="hist-label">Today</span>
            <span class="hist-val">${formatMinutes(totalRestMin)}</span>
            <span class="hist-sub">Sleep: ${formatMinutes(dailySleepMin)}</span>
            <span class="hist-sub">Nap: ${formatMinutes(dailyNapMin)}</span>
          </div>
          <div class="history-card" @click=${() => this._moreInfo(entities.weekly_sleep)}>
            <span class="hist-label">This Week</span>
            <span class="hist-val">${formatMinutes(weeklySleepMin + weeklyNapMin)}</span>
            <span class="hist-sub">Sleep: ${formatMinutes(weeklySleepMin)}</span>
            <span class="hist-sub">Nap: ${formatMinutes(weeklyNapMin)}</span>
          </div>
          <div class="history-card" @click=${() => this._moreInfo(entities.monthly_sleep)}>
            <span class="hist-label">This Month</span>
            <span class="hist-val">${formatMinutes(monthlySleepMin + monthlyNapMin)}</span>
            <span class="hist-sub">Sleep: ${formatMinutes(monthlySleepMin)}</span>
            <span class="hist-sub">Nap: ${formatMinutes(monthlyNapMin)}</span>
          </div>
        </div>
      </div>
    `;
  }

  // --- VIEW 4: LOCATION & BASES ---
  _renderLocationView(entities, trackerObj, isLost) {
    const placeName = entities.place_name ? this.hass.states[entities.place_name]?.state : "Unknown Place";
    const placeAddress = entities.place_address ? this.hass.states[entities.place_address]?.state : "";
    const lat = trackerObj?.attributes?.latitude;
    const lon = trackerObj?.attributes?.longitude;
    const accuracy = trackerObj?.attributes?.gps_accuracy;
    const zone = trackerObj?.attributes?.in_zones ? trackerObj.attributes.in_zones.join(", ") : trackerObj?.state || "Unknown";
    const connectedRaw = entities.connected_to ? this.hass.states[entities.connected_to]?.state : "Unknown";
    const connectedClean = formatConnection(connectedRaw);

    const hasCoords = lat !== undefined && lon !== undefined && lat !== null && lon !== null;

    return html`
      <div class="view-container location ${this._animDirection}">
        <!-- LOCATION CARD -->
        <div class="location-card">
          <div class="location-card-header">
            <ha-icon icon="mdi:map-marker" class="loc-pin"></ha-icon>
            <div class="loc-titles">
              <span class="loc-primary">${placeName}</span>
              ${placeAddress ? html`<span class="loc-secondary">${placeAddress}</span>` : ""}
            </div>
            <div class="loc-zone-chip">${zone}</div>
          </div>

          ${hasCoords
            ? html`
                <div class="coords-row">
                  <div class="coord-item">
                    <span class="coord-label">Coordinates</span>
                    <span class="coord-val">${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}</span>
                  </div>
                  ${accuracy !== undefined
                    ? html`
                        <div class="coord-item">
                          <span class="coord-label">GPS Accuracy</span>
                          <span class="coord-val">&plusmn;${accuracy} m</span>
                        </div>
                      `
                    : ""}
                </div>
                <div class="map-action-row">
                  <a
                    href="https://www.google.com/maps/search/?api=1&query=${lat},${lon}"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="map-btn"
                  >
                    <ha-ripple></ha-ripple>
                    <ha-icon icon="mdi:google-maps"></ha-icon>
                    <span>Open in Google Maps</span>
                  </a>
                </div>
              `
            : ""}
        </div>

        <!-- CONNECTION & SIGNAL STATUS -->
        <div class="connection-status-card">
          <div class="conn-item">
            <ha-icon icon="mdi:radio-tower" class="conn-icon"></ha-icon>
            <div class="conn-details">
              <span class="conn-title">Collar Connection</span>
              <span class="conn-val">${connectedClean}</span>
            </div>
          </div>
        </div>

        <!-- TRYFI BASE STATIONS -->
        ${entities.bases && entities.bases.length > 0
          ? html`
              <div class="card-section-title">Fi Base Stations</div>
              <div class="bases-grid">
                ${entities.bases.map((baseId) => {
                  const stateObj = this.hass.states[baseId];
                  const isOnline = stateObj?.state?.toLowerCase() === "online";
                  const baseName = stateObj?.attributes?.friendly_name || baseId.split(".")[1].replace(/_/g, " ");
                  return html`
                    <div class="base-card" @click=${() => this._moreInfo(baseId)}>
                      <ha-icon
                        icon="mdi:wifi"
                        style="color: ${isOnline ? 'var(--success-color, #4CAF50)' : 'var(--error-color, #F44336)'}"
                      ></ha-icon>
                      <span class="base-name">${baseName}</span>
                      <span class="base-status ${isOnline ? 'online' : 'offline'}">${stateObj?.state || 'Unknown'}</span>
                    </div>
                  `;
                })}
              </div>
            `
          : ""}

        <!-- EMERGENCY TRIGGER -->
        <div
          class="emergency-lost-trigger ${isLost ? 'active' : ''}"
          @click=${() => this._promptLostMode(entities.lost_mode, isLost ? "Lost" : "Safe")}
        >
          <ha-icon icon="mdi:alert-octagon"></ha-icon>
          <span>${isLost ? "DEACTIVATE LOST DOG MODE" : "ACTIVATE EMERGENCY LOST MODE"}</span>
        </div>
      </div>
    `;
  }

  // --- COLLAR COLOR PICKER MODAL (POPUP MODE) ---
  _renderColorPickerModal(lightEntity) {
    return html`
      <div class="popup-overlay" @click=${() => (this._showColorPicker = false)}>
        <div
          class="popup-content"
          role="dialog"
          aria-modal="true"
          aria-label="Collar LED Color"
          @click=${(e) => e.stopPropagation()}
        >
          <div class="popup-header">
            <button
              type="button"
              class="popup-close-btn"
              aria-label="Close"
              @click=${() => (this._showColorPicker = false)}
            >
              <ha-ripple></ha-ripple>
              <ha-icon icon="mdi:close"></ha-icon>
            </button>
            <div class="popup-title-wrap">
              <h3 class="popup-title">Collar LED Color</h3>
              <span class="popup-subtitle">Tap a swatch to update collar light</span>
            </div>
          </div>
          <div class="popup-swatch-grid">
            ${COLLAR_COLORS.map(
              (c) => html`
                <button
                  type="button"
                  class="popup-color-swatch"
                  style="background-color: ${c.hex}"
                  title="${c.name}"
                  aria-label="${c.name}"
                  @click=${() => this._setCollarColor(lightEntity, c.rgb, c.name)}
                >
                  <ha-ripple></ha-ripple>
                </button>
              `
            )}
          </div>
        </div>
      </div>
    `;
  }

  // --- CONFIRMATION MODAL ---
  _renderConfirmModal() {
    if (!this._confirmModal) return html``;
    const { title, message, confirmText, confirmColor } = this._confirmModal;

    return html`
      <div class="modal-backdrop" @click=${() => this._closeModal()}>
        <div
          class="modal-box"
          role="alertdialog"
          aria-modal="true"
          aria-label=${title}
          @click=${(e) => e.stopPropagation()}
        >
          <div class="modal-header">
            <ha-icon icon="mdi:alert-circle" style="color: ${confirmColor}"></ha-icon>
            <h3 class="modal-title">${title}</h3>
          </div>
          <p class="modal-body">${message}</p>
          <div class="modal-actions">
            <button type="button" class="modal-btn btn-cancel" @click=${() => this._closeModal()}>
              <ha-ripple></ha-ripple>
              Cancel
            </button>
            <button
              type="button"
              class="modal-btn btn-confirm"
              style="background: ${confirmColor}"
              @click=${() => this._executeLostMode()}
            >
              <ha-ripple></ha-ripple>
              ${confirmText}
            </button>
          </div>
        </div>
      </div>
    `;
  }
  // --- STYLES ---
  static get styles() {
    return css`
      :host {
        display: block;
        width: 100%;
        box-sizing: border-box;
        font-family: var(--ha-font-family-body, var(--font-family, inherit));

        /* Material 3 Expressive Surface Hierarchy (Nerwyn Material You v5 + HA fallbacks) */
        --m3-surface-low: var(--md-sys-color-surface-container-low, var(--card-background-color, #fff));
        --m3-surface: var(--md-sys-color-surface-container, rgba(128, 128, 128, 0.08));
        --m3-surface-high: var(--md-sys-color-surface-container-high, rgba(128, 128, 128, 0.12));
        --m3-surface-highest: var(--md-sys-color-surface-container-highest, rgba(128, 128, 128, 0.16));
        --m3-on-surface: var(--md-sys-color-on-surface, var(--primary-text-color));
        --m3-on-surface-variant: var(--md-sys-color-on-surface-variant, var(--secondary-text-color));
        --m3-outline-variant: var(--md-sys-color-outline-variant, var(--divider-color, rgba(128, 128, 128, 0.22)));

        /* Material 3 Accent Roles */
        --m3-primary: var(--md-sys-color-primary, var(--primary-color, #03a9f4));
        --m3-on-primary: var(--md-sys-color-on-primary, var(--text-primary-color, #fff));
        --m3-primary-container: var(--md-sys-color-primary-container, color-mix(in srgb, var(--m3-primary) 18%, transparent));
        --m3-on-primary-container: var(--md-sys-color-on-primary-container, var(--m3-primary));
        --m3-secondary-container: var(--md-sys-color-secondary-container, color-mix(in srgb, var(--m3-primary) 14%, var(--m3-surface-high)));
        --m3-on-secondary-container: var(--md-sys-color-on-secondary-container, var(--m3-on-surface));
        --m3-tertiary: var(--md-sys-color-tertiary, #9333ea);
        --m3-tertiary-container: var(--md-sys-color-tertiary-container, color-mix(in srgb, var(--m3-tertiary) 18%, transparent));
        --m3-on-tertiary-container: var(--md-sys-color-on-tertiary-container, var(--m3-tertiary));
        --m3-error: var(--md-sys-color-error, var(--error-color, #dc2626));
        --m3-error-container: var(--md-sys-color-error-container, color-mix(in srgb, var(--m3-error) 18%, transparent));
        --m3-on-error-container: var(--md-sys-color-on-error-container, var(--m3-error));

        /* Harmonized Semantic Colors */
        --m3-good: var(--success-color, #16a34a);
        --m3-warn: var(--warning-color, #d97706);
        --m3-danger: var(--error-color, #dc2626);
        --m3-info: var(--info-color, #0284c7);

        /* Material 3 Expressive Shape Scale */
        --m3-radius-card: var(--ha-card-border-radius, var(--md-sys-shape-corner-extra-large, 28px));
        --m3-radius-inner: clamp(16px, calc(var(--ha-card-border-radius, 28px) - 8px), 20px);
        --m3-radius-lg: var(--md-sys-shape-corner-large, 16px);
        --m3-radius-md: var(--md-sys-shape-corner-medium, 12px);
        --m3-radius-sm: var(--md-sys-shape-corner-small, 8px);
        --m3-radius-full: var(--md-sys-shape-corner-full, 9999px);

        /* Material 3 Expressive Spring Motion */
        --m3-spatial-fast: var(--md-sys-motion-expressive-spatial-fast, 350ms cubic-bezier(0.42, 1.67, 0.21, 0.90));
        --m3-spatial-default: var(--md-sys-motion-expressive-spatial-default, 500ms cubic-bezier(0.38, 1.21, 0.22, 1.00));
        --m3-effects-fast: var(--md-sys-motion-expressive-effects-fast, 150ms cubic-bezier(0.31, 0.94, 0.34, 1.00));
        --m3-effects-default: var(--md-sys-motion-expressive-effects-default, 200ms cubic-bezier(0.34, 0.80, 0.34, 1.00));

        /* State Layers & Focus */
        --m3-state-hover: color-mix(in srgb, var(--m3-on-surface) 8%, transparent);
        --m3-state-press: color-mix(in srgb, var(--m3-on-surface) 12%, transparent);
        --m3-focus-ring: var(--wa-focus-ring, 3px solid var(--md-sys-color-secondary, var(--m3-primary)));
      }

      button:focus-visible,
      a:focus-visible,
      .nav-item:focus-visible,
      .control-card:focus-visible,
      .stat-tile:focus-visible,
      .segment:focus-visible,
      .place-banner:focus-visible,
      .emergency-lost-trigger:focus-visible {
        outline: var(--m3-focus-ring);
        outline-offset: 2px;
      }

      ha-card {
        border-radius: var(--m3-radius-card);
        background: var(--ha-card-background, var(--m3-surface-low));
        box-shadow: var(--ha-card-box-shadow, var(--md-sys-elevation-level1, 0 2px 4px rgba(0, 0, 0, 0.1)));
        overflow: hidden;
        color: var(--m3-on-surface);
        display: flex;
        flex-direction: column;
        position: relative;
        width: 100%;
        box-sizing: border-box;
        transition: border var(--m3-effects-default), box-shadow var(--m3-effects-default);
      }

      ha-card.is-lost {
        border: 2px solid var(--m3-danger);
        box-shadow: 0 0 16px color-mix(in srgb, var(--m3-danger) 40%, transparent);
      }

      /* TOAST NOTIFICATION (M3 SNACKBAR) */
      .toast {
        position: absolute;
        bottom: 16px;
        top: auto;
        left: 50%;
        transform: translateX(-50%) translateY(20px);
        background: var(--md-sys-color-inverse-surface, #303030);
        color: var(--md-sys-color-inverse-on-surface, #f5f5f5);
        padding: 10px 16px;
        border-radius: 4px;
        font-size: 0.85em;
        font-weight: 500;
        pointer-events: none;
        opacity: 0;
        transition: opacity var(--m3-effects-default), transform var(--m3-spatial-fast);
        z-index: 10;
        display: flex;
        align-items: center;
        gap: 8px;
        max-width: calc(100% - 32px);
        box-sizing: border-box;
        box-shadow: var(--md-sys-elevation-level3, 0 4px 12px rgba(0, 0, 0, 0.25));
      }
      .toast.show {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }

      /* HEADER */
      .header {
        padding: 16px 16px 14px;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        border-bottom: 1px solid var(--m3-outline-variant);
        margin-bottom: 16px;
        flex-shrink: 0;
      }
      .header-left {
        display: flex;
        flex-direction: column;
      }
      .title {
        font-family: var(--ha-font-family-heading, var(--font-family, inherit));
        font-size: var(--md-sys-typescale-emphasized-headline-small-size, 22px);
        font-weight: var(--md-sys-typescale-emphasized-headline-small-weight, 600);
        line-height: var(--md-sys-typescale-headline-small-line-height, 28px);
        letter-spacing: var(--md-sys-typescale-headline-small-tracking, -0.01em);
        margin: 0;
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--m3-on-surface);
      }
      .title-icon {
        color: var(--m3-primary);
      }
      .subtitle {
        color: var(--m3-on-surface-variant);
        font-size: var(--md-sys-typescale-body-medium-size, 13px);
        margin-top: 2px;
        margin-bottom: 0;
        font-weight: 400;
      }
      .status-chip {
        font-size: 11px;
        font-weight: 700;
        padding: 4px 10px;
        border-radius: var(--m3-radius-full);
        text-transform: uppercase;
        letter-spacing: 0.5px;
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .status-chip.home {
        background: color-mix(in srgb, var(--m3-good) 16%, transparent);
        color: var(--m3-good);
      }
      .status-chip.away {
        background: color-mix(in srgb, var(--m3-info) 16%, transparent);
        color: var(--m3-info);
      }
      .status-chip.charging {
        background: color-mix(in srgb, var(--m3-warn) 18%, transparent);
        color: var(--m3-warn);
      }
      .status-chip.lost {
        background: color-mix(in srgb, var(--m3-danger) 20%, transparent);
        color: var(--m3-danger);
        animation: pulseAlert 1.5s infinite;
      }
      .alert-icon {
        --mdc-icon-size: 14px;
      }

      /* EXPANDING PILLS NAVIGATION BAR */
      .nav-bar {
        display: flex;
        justify-content: center;
        flex-wrap: wrap;
        gap: 8px;
        background: transparent;
        padding: 0 12px 12px 12px;
        margin-bottom: 8px;
        border-bottom: 1px solid var(--m3-outline-variant);
        flex-shrink: 0;
      }
      .nav-item {
        position: relative;
        overflow: hidden;
        min-height: 40px;
        padding: 8px 14px;
        box-sizing: border-box;
        cursor: pointer;
        color: var(--m3-on-surface-variant);
        border-radius: var(--m3-radius-full);
        transition: background var(--m3-effects-default), color var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
      }
      .nav-item:hover:not(.active) {
        background-color: var(--m3-state-hover);
        color: var(--m3-on-surface);
      }
      .nav-item:active {
        border-radius: var(--m3-radius-md);
        transform: scale(0.95);
      }
      .nav-item.active {
        background-color: var(--m3-secondary-container);
        color: var(--m3-on-secondary-container);
        box-shadow: var(--md-sys-elevation-level1, 0 1px 4px rgba(0, 0, 0, 0.12));
      }
      .nav-item ha-icon {
        --mdc-icon-size: 20px;
      }
      .nav-item span {
        max-width: 0;
        opacity: 0;
        overflow: hidden;
        white-space: nowrap;
        transition: max-width var(--m3-spatial-fast), opacity var(--m3-effects-fast), margin-left var(--m3-spatial-fast);
        font-weight: 600;
        font-size: 0.82em;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
      .nav-item.active span {
        max-width: 90px;
        opacity: 1;
        margin-left: 8px;
      }

      /* CARD CONTENT */
      .card-content {
        padding: 8px 16px 16px;
        box-sizing: border-box;
        position: relative;
        width: 100%;
      }

      .view-container {
        display: flex;
        flex-direction: column;
        gap: 12px;
        width: 100%;
        animation-duration: 0.3s;
        animation-fill-mode: both;
      }
      .slide-left {
        animation-name: slideInLeft;
      }
      .slide-right {
        animation-name: slideInRight;
      }

      @keyframes slideInLeft {
        from { opacity: 0; transform: translateX(20px); }
        to { opacity: 1; transform: translateX(0); }
      }
      @keyframes slideInRight {
        from { opacity: 0; transform: translateX(-20px); }
        to { opacity: 1; transform: translateX(0); }
      }
      @keyframes pulseAlert {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.05); opacity: 0.8; }
      }

      /* HERO SECTION (OVERVIEW) */
      .hero-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        width: 100%;
      }
      .avatar-wrapper {
        position: relative;
        width: 160px;
        height: 160px;
        border-radius: var(--m3-radius-full);
        padding: 4px;
        background: linear-gradient(135deg, color-mix(in srgb, var(--m3-primary) 30%, transparent), var(--m3-surface));
        box-shadow: var(--md-sys-elevation-level2, 0 4px 16px rgba(0, 0, 0, 0.12));
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .avatar-wrapper.lost-glow {
        box-shadow: 0 0 20px color-mix(in srgb, var(--m3-danger) 60%, transparent);
        animation: pulseAlert 1.5s infinite;
      }
      .pet-avatar {
        width: 100%;
        height: 100%;
        border-radius: var(--m3-radius-full);
        object-fit: cover;
      }
      .avatar-fallback {
        width: 100%;
        height: 100%;
        border-radius: var(--m3-radius-full);
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--m3-surface-high);
      }
      .avatar-fallback ha-icon {
        --mdc-icon-size: 72px;
        color: var(--m3-on-surface-variant);
      }

      /* BATTERY RING OVERLAY */
      .battery-ring-container {
        position: absolute;
        bottom: -6px;
        right: -6px;
        width: 60px;
        height: 60px;
        border-radius: var(--m3-radius-full);
        background: var(--m3-surface-low);
        box-shadow: var(--md-sys-elevation-level2, 0 2px 8px rgba(0, 0, 0, 0.18));
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        z-index: 2;
      }
      .battery-ring {
        width: 100%;
        height: 100%;
        transform: rotate(-90deg);
      }
      .ring-bg {
        fill: none;
        stroke: var(--m3-surface-highest);
        stroke-width: 8;
      }
      .ring-progress {
        fill: none;
        stroke-width: 8;
        stroke-linecap: round;
        transition: stroke-dashoffset var(--m3-spatial-default);
      }
      .battery-ring-content {
        position: absolute;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ring-val {
        font-size: 13px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
      }
      .charge-bolt {
        --mdc-icon-size: 20px;
        color: var(--m3-warn);
        animation: pulseAlert 1s infinite;
      }

      /* BADGES */
      .badge-pill {
        position: absolute;
        background: var(--m3-surface-high);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        color: var(--m3-on-surface);
        padding: 4px 10px;
        border-radius: var(--m3-radius-full);
        font-size: 11px;
        font-weight: 600;
        box-shadow: var(--md-sys-elevation-level1, 0 2px 6px rgba(0, 0, 0, 0.14));
        display: flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        z-index: 2;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .badge-pill:active {
        transform: scale(0.95);
      }
      .badge-pill ha-icon {
        --mdc-icon-size: 14px;
        color: var(--m3-primary);
      }
      .badge-pill.top-left {
        top: 0px;
        left: -15px;
      }
      .badge-pill.top-right {
        top: 0px;
        right: -15px;
      }

      /* PLACE BANNER */
      .place-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        padding: 10px 14px;
        border-radius: var(--m3-radius-md);
        cursor: pointer;
        width: 100%;
        box-sizing: border-box;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .place-banner:hover {
        background: var(--m3-surface-high);
      }
      .place-banner:active {
        transform: scale(0.99);
      }
      .place-icon {
        color: var(--m3-primary);
        --mdc-icon-size: 22px;
      }
      .place-info {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .place-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--m3-on-surface);
      }
      .place-address {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* ACTION CONTROLS ROW */
      .action-controls-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        width: 100%;
      }
      .control-card {
        position: relative;
        overflow: hidden;
        min-height: 44px;
        min-width: 0;
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 10px 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        cursor: pointer;
        box-sizing: border-box;
        transition: background var(--m3-effects-fast), border-color var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
      }
      .control-card:hover {
        background: var(--m3-surface-high);
        border-color: var(--m3-primary);
      }
      .control-card:active {
        border-radius: var(--m3-radius-sm);
        transform: scale(0.97);
      }
      .control-main {
        position: relative;
        overflow: hidden;
        display: flex;
        align-items: center;
        gap: 10px;
        flex-grow: 1;
        min-width: 0;
      }
      .led-bulb-indicator {
        width: 14px;
        height: 14px;
        border-radius: var(--m3-radius-full);
        border: 2px solid var(--m3-outline-variant);
        transition: all var(--m3-effects-default);
      }
      .control-text {
        display: flex;
        flex-direction: column;
      }
      .control-label {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
        font-weight: 500;
      }
      .control-status {
        font-size: 13px;
        font-weight: 700;
        color: var(--m3-on-surface);
      }
      .control-status.status-danger {
        color: var(--m3-danger);
      }
      .color-palette-btn {
        position: relative;
        overflow: hidden;
        min-width: 36px;
        min-height: 36px;
        padding: 6px;
        box-sizing: border-box;
        border-radius: var(--m3-radius-full);
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--m3-on-surface-variant);
        transition: background var(--m3-effects-fast), color var(--m3-effects-fast);
      }
      .color-palette-btn:hover {
        color: var(--m3-primary);
        background: var(--m3-state-hover);
      }
      .control-icon {
        --mdc-icon-size: 22px;
        color: var(--m3-good);
        margin-right: 8px;
      }
      .control-card.is-lost-active {
        background: color-mix(in srgb, var(--m3-danger) 14%, transparent);
        border-color: var(--m3-danger);
      }
      .control-card.is-lost-active .control-icon {
        color: var(--m3-danger);
      }

      /* COLOR SWATCH DRAWER */
      .color-drawer {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        padding: 10px 12px;
        border-radius: var(--m3-radius-md);
        width: 100%;
        box-sizing: border-box;
      }
      .drawer-title {
        font-size: 11px;
        font-weight: 600;
        color: var(--m3-on-surface-variant);
        margin-bottom: 8px;
      }
      .swatch-grid {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .color-swatch {
        width: 26px;
        height: 26px;
        border-radius: var(--m3-radius-full);
        cursor: pointer;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
        border: 2px solid var(--m3-surface-low);
        transition: transform var(--m3-spatial-fast);
      }
      .color-swatch:hover {
        transform: scale(1.2);
      }
      /* STATS GRID */
      .stats-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        width: 100%;
      }
      .stat-tile {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 10px 12px;
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .stat-tile:hover {
        background: var(--m3-surface-high);
        transform: translateY(-2px);
      }
      .stat-tile:active {
        transform: scale(0.97);
      }
      .stat-icon-wrapper {
        width: 36px;
        height: 36px;
        border-radius: var(--m3-radius-sm);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .stat-icon-wrapper ha-icon {
        --mdc-icon-size: 20px;
      }
      .steps-bg { background: color-mix(in srgb, var(--m3-good) 16%, transparent); color: var(--m3-good); }
      .dist-bg { background: color-mix(in srgb, var(--m3-info) 16%, transparent); color: var(--m3-info); }
      .sleep-bg { background: color-mix(in srgb, var(--m3-tertiary) 16%, transparent); color: var(--m3-tertiary); }
      .nap-bg { background: color-mix(in srgb, var(--m3-warn) 16%, transparent); color: var(--m3-warn); }

      .stat-data {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .stat-val {
        font-size: 15px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .stat-label {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
      }

      /* ACTIVITY VIEW STYLES - M3E CONNECTED BUTTON GROUP */
      .segmented-control {
        display: flex;
        background: transparent;
        border: none;
        border-radius: 0;
        padding: 0;
        gap: 2px;
        width: 100%;
        box-sizing: border-box;
      }
      .segment {
        position: relative;
        overflow: hidden;
        flex: 1;
        min-height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 8px 12px;
        box-sizing: border-box;
        font-size: 12px;
        font-weight: 600;
        background: var(--m3-surface-high);
        border-radius: 8px;
        cursor: pointer;
        color: var(--m3-on-surface-variant);
        transition: background var(--m3-effects-default), color var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
      }
      .segment:first-child {
        border-top-left-radius: var(--m3-radius-full);
        border-bottom-left-radius: var(--m3-radius-full);
      }
      .segment:last-child {
        border-top-right-radius: var(--m3-radius-full);
        border-bottom-right-radius: var(--m3-radius-full);
      }
      .segment:hover:not(.active) {
        background: color-mix(in srgb, var(--m3-surface-high) 85%, var(--m3-on-surface) 15%);
        color: var(--m3-on-surface);
      }
      .segment:active {
        border-radius: var(--m3-radius-sm);
        transform: scale(0.96);
      }
      .segment.active {
        background: var(--m3-secondary-container);
        color: var(--m3-on-secondary-container);
        border-radius: var(--m3-radius-full);
        box-shadow: var(--md-sys-elevation-level1, 0 1px 4px rgba(0, 0, 0, 0.12));
      }

      .goal-ring-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-lg);
        padding: 16px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
      }
      .goal-ring-wrapper {
        position: relative;
        width: 140px;
        height: 140px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .goal-svg {
        width: 100%;
        height: 100%;
        transform: rotate(-90deg);
      }
      .goal-ring-bg {
        fill: none;
        stroke: var(--m3-surface-highest);
        stroke-width: 10;
      }
      .goal-ring-bar {
        fill: none;
        stroke-width: 10;
        stroke-linecap: round;
        transition: stroke-dashoffset var(--m3-spatial-default);
      }
      .goal-center-text {
        position: absolute;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
      }
      .goal-steps-val {
        font-size: 22px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
        line-height: 1.1;
      }
      .goal-steps-unit {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
      .goal-pct-chip {
        font-size: 10px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        padding: 2px 8px;
        border-radius: var(--m3-radius-full);
        background: var(--m3-primary-container);
        color: var(--m3-on-primary-container);
        margin-top: 4px;
      }
      .goal-pct-chip.goal-met {
        background: color-mix(in srgb, var(--m3-good) 18%, transparent);
        color: var(--m3-good);
      }
      .goal-stats-row {
        display: flex;
        justify-content: space-around;
        width: 100%;
        border-top: 1px solid var(--m3-outline-variant);
        padding-top: 10px;
      }
      .goal-substat {
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      .substat-label {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
      }
      .substat-val {
        font-size: 14px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
      }

      .card-section-title {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--m3-on-surface-variant);
        margin-top: 4px;
      }
      .metrics-row-container {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 8px;
      }
      .metric-summary-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .metric-summary-card:hover {
        background: var(--m3-surface-high);
      }
      .metric-summary-card:active {
        transform: scale(0.97);
      }
      .metric-tag {
        font-size: 11px;
        font-weight: 600;
        color: var(--m3-on-surface-variant);
      }
      .metric-main {
        font-size: 14px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
      }
      .metric-sub {
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface-variant);
      }

      /* WELLNESS VIEW */
      .wellness-hero-card {
        background: linear-gradient(135deg, color-mix(in srgb, var(--m3-tertiary) 12%, transparent), color-mix(in srgb, var(--m3-info) 6%, transparent));
        border: 1px solid color-mix(in srgb, var(--m3-tertiary) 24%, transparent);
        border-radius: var(--m3-radius-lg);
        padding: 14px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .wellness-hero-left {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .wellness-icon-ring {
        width: 42px;
        height: 42px;
        border-radius: var(--m3-radius-full);
        background: var(--m3-tertiary-container);
        color: var(--m3-on-tertiary-container);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .wellness-icon-ring ha-icon {
        --mdc-icon-size: 24px;
      }
      .wellness-title {
        font-size: 12px;
        color: var(--m3-on-surface-variant);
        font-weight: 500;
      }
      .wellness-hero-val {
        font-size: 20px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
      }
      .wellness-badge {
        background: var(--m3-tertiary-container);
        color: var(--m3-on-tertiary-container);
        padding: 4px 10px;
        border-radius: var(--m3-radius-full);
        font-size: 11px;
        font-weight: 700;
      }

      .sleep-ratio-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ratio-header {
        display: flex;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 600;
        color: var(--m3-on-surface);
      }
      .ratio-sub {
        color: var(--m3-on-surface-variant);
        font-variant-numeric: tabular-nums;
      }
      .dual-progress-bar {
        height: 8px;
        border-radius: var(--m3-radius-full);
        background: transparent;
        display: flex;
        align-items: center;
        gap: 4px;
        width: 100%;
      }
      .dual-progress-bar::after {
        content: "";
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: var(--m3-primary);
        flex-shrink: 0;
      }
      .bar-segment {
        height: 100%;
        border-radius: var(--m3-radius-full);
        min-width: 4px;
        transition: width var(--m3-spatial-default);
      }
      .bar-segment.deep-sleep {
        background: var(--m3-tertiary);
      }
      .bar-segment.nap-sleep {
        background: var(--m3-info);
      }
      .ratio-legend {
        display: flex;
        gap: 16px;
        font-size: 11px;
        color: var(--m3-on-surface-variant);
        margin-top: 2px;
      }
      .legend-item {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: var(--m3-radius-full);
      }
      .deep-dot { background: var(--m3-tertiary); }
      .nap-dot { background: var(--m3-info); }

      .wellness-history-grid {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 8px;
      }
      .history-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 10px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .history-card:hover {
        background: var(--m3-surface-high);
      }
      .history-card:active {
        transform: scale(0.97);
      }
      .hist-label {
        font-size: 11px;
        font-weight: 600;
        color: var(--m3-on-surface-variant);
      }
      .hist-val {
        font-size: 14px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
        margin: 2px 0;
      }
      .hist-sub {
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface-variant);
      }

      /* LOCATION VIEW */
      .location-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-lg);
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .location-card-header {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .loc-pin {
        --mdc-icon-size: 26px;
        color: var(--m3-primary);
      }
      .loc-titles {
        display: flex;
        flex-direction: column;
        flex-grow: 1;
        overflow: hidden;
      }
      .loc-primary {
        font-size: 15px;
        font-weight: 700;
        color: var(--m3-on-surface);
      }
      .loc-secondary {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
      }
      .loc-zone-chip {
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: var(--m3-radius-full);
        background: color-mix(in srgb, var(--m3-good) 16%, transparent);
        color: var(--m3-good);
        text-transform: uppercase;
      }
      .coords-row {
        display: flex;
        justify-content: space-between;
        border-top: 1px solid var(--m3-outline-variant);
        padding-top: 8px;
      }
      .coord-item {
        display: flex;
        flex-direction: column;
      }
      .coord-label {
        font-size: 10px;
        color: var(--m3-on-surface-variant);
      }
      .coord-val {
        font-size: 12px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--m3-on-surface);
      }
      .map-action-row {
        display: flex;
        justify-content: flex-end;
      }
      .map-btn {
        position: relative;
        overflow: hidden;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 36px;
        gap: 6px;
        background: var(--m3-primary);
        color: var(--m3-on-primary);
        padding: 8px 16px;
        box-sizing: border-box;
        border-radius: var(--m3-radius-full);
        font-size: 12px;
        font-weight: 600;
        text-decoration: none;
        transition: filter var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
      }
      .map-btn:hover {
        filter: brightness(1.06);
      }
      .map-btn:active {
        border-radius: var(--m3-radius-sm);
        transform: scale(0.95);
      }
      .map-btn ha-icon {
        --mdc-icon-size: 16px;
      }

      .connection-status-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 10px 14px;
      }
      .conn-item {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .conn-icon {
        color: var(--m3-primary);
        --mdc-icon-size: 22px;
      }
      .conn-details {
        display: flex;
        flex-direction: column;
      }
      .conn-title {
        font-size: 11px;
        color: var(--m3-on-surface-variant);
      }
      .conn-val {
        font-size: 13px;
        font-weight: 700;
        color: var(--m3-on-surface);
      }

      .bases-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .base-card {
        background: var(--m3-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--m3-radius-md);
        padding: 10px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .base-card:hover {
        background: var(--m3-surface-high);
      }
      .base-card:active {
        transform: scale(0.97);
      }
      .base-name {
        font-size: 12px;
        font-weight: 600;
        text-transform: capitalize;
        color: var(--m3-on-surface);
      }
      .base-status {
        font-size: 10px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: var(--m3-radius-full);
      }
      .base-status.online { background: color-mix(in srgb, var(--m3-good) 16%, transparent); color: var(--m3-good); }
      .base-status.offline { background: color-mix(in srgb, var(--m3-danger) 16%, transparent); color: var(--m3-danger); }

      .emergency-lost-trigger {
        position: relative;
        overflow: hidden;
        min-height: 44px;
        margin-top: 4px;
        background: color-mix(in srgb, var(--m3-danger) 12%, transparent);
        border: 1px solid color-mix(in srgb, var(--m3-danger) 55%, transparent);
        color: var(--m3-danger);
        border-radius: var(--m3-radius-full);
        padding: 11px 16px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: background var(--m3-effects-fast), color var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
      }
      .emergency-lost-trigger:hover {
        background: var(--m3-danger);
        color: #ffffff;
      }
      .emergency-lost-trigger:active {
        border-radius: var(--m3-radius-md);
        transform: scale(0.97);
      }
      .emergency-lost-trigger.active {
        background: var(--m3-danger);
        color: #ffffff;
        animation: pulseAlert 1.5s infinite;
      }

      /* M3 BASIC DIALOG */
      .modal-backdrop {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.52);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 20;
        padding: 16px;
      }
      .modal-box {
        background: var(--m3-surface-high);
        color: var(--m3-on-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: 28px;
        padding: 24px;
        width: 100%;
        max-width: 320px;
        box-shadow: var(--md-sys-elevation-level3, 0 8px 24px rgba(0, 0, 0, 0.3));
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .modal-header {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .modal-header ha-icon {
        --mdc-icon-size: 26px;
      }
      .modal-title {
        margin: 0;
        font-family: var(--ha-font-family-heading, var(--font-family, inherit));
        font-size: var(--md-sys-typescale-headline-small-size, 18px);
        font-weight: 600;
        color: var(--m3-on-surface);
      }
      .modal-body {
        margin: 0;
        font-size: var(--md-sys-typescale-body-medium-size, 13.5px);
        color: var(--m3-on-surface-variant);
        line-height: 1.45;
      }
      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 4px;
      }
      .modal-btn {
        position: relative;
        overflow: hidden;
        min-height: 40px;
        padding: 9px 18px;
        border-radius: var(--m3-radius-full);
        font-family: inherit;
        font-size: var(--md-sys-typescale-label-large-size, 13px);
        font-weight: 600;
        border: none;
        cursor: pointer;
        transition: background var(--m3-effects-fast), filter var(--m3-effects-fast), border-radius var(--m3-spatial-fast), transform var(--m3-spatial-fast);
      }
      .modal-btn:active {
        border-radius: var(--m3-radius-sm);
        transform: scale(0.95);
      }
      .btn-cancel {
        background: var(--m3-surface-highest);
        color: var(--m3-on-surface);
      }
      .btn-cancel:hover {
        background: var(--m3-state-hover);
      }
      .btn-confirm {
        color: var(--m3-on-primary);
      }
      .btn-confirm:hover {
        filter: brightness(1.06);
      }

      /* M3E POPUP MODAL / MOBILE BOTTOM SHEET (COLOR PICKER) */
      .popup-overlay {
        position: fixed;
        inset: 0;
        background: var(--mdc-dialog-scrim-color, rgba(0, 0, 0, 0.45));
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 9999;
        padding: 16px;
        animation: petPopupFadeIn var(--m3-effects-fast);
      }
      .popup-content {
        background: var(--ha-dialog-surface-background, var(--m3-surface-high));
        color: var(--m3-on-surface);
        border: 1px solid color-mix(in srgb, var(--m3-outline-variant) 55%, transparent);
        border-radius: var(--ha-dialog-border-radius, 28px);
        padding: 20px 22px 24px;
        width: 100%;
        max-width: 360px;
        box-shadow: var(--md-sys-elevation-level3, 0 12px 32px rgba(0, 0, 0, 0.32));
        display: flex;
        flex-direction: column;
        gap: 16px;
        box-sizing: border-box;
        animation: petPopupScaleIn var(--m3-spatial-default);
      }
      .popup-header {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .popup-close-btn {
        position: relative;
        overflow: hidden;
        width: 40px;
        height: 40px;
        min-width: 40px;
        border-radius: var(--m3-radius-full);
        border: none;
        background: var(--m3-surface-highest);
        color: var(--m3-on-surface);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: background var(--m3-effects-fast), transform var(--m3-spatial-fast);
      }
      .popup-close-btn:hover {
        background: var(--m3-state-hover);
      }
      .popup-close-btn:active {
        transform: scale(0.92);
      }
      .popup-close-btn ha-icon {
        --mdc-icon-size: 20px;
      }
      .popup-title-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .popup-title {
        margin: 0;
        font-family: var(--ha-font-family-heading, var(--font-family, inherit));
        font-size: var(--md-sys-typescale-title-large-size, 18px);
        font-weight: 600;
        color: var(--m3-on-surface);
        line-height: 1.25;
      }
      .popup-subtitle {
        font-size: 12px;
        color: var(--m3-on-surface-variant);
      }
      .popup-swatch-grid {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 12px;
        justify-items: center;
        padding: 4px 0;
      }
      .popup-color-swatch {
        position: relative;
        overflow: hidden;
        width: 42px;
        height: 42px;
        border-radius: var(--m3-radius-full);
        cursor: pointer;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
        border: 2px solid var(--m3-surface-low);
        padding: 0;
        transition: transform var(--m3-spatial-fast), box-shadow var(--m3-effects-fast);
      }
      .popup-color-swatch:hover {
        transform: scale(1.14);
        box-shadow: 0 4px 10px rgba(0, 0, 0, 0.3);
      }
      .popup-color-swatch:active {
        transform: scale(0.95);
      }
      @keyframes petPopupFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes petPopupScaleIn {
        from { opacity: 0; transform: scale(0.94) translateY(8px); }
        to { opacity: 1; transform: scale(1) translateY(0); }
      }
      @keyframes petSheetSlideUp {
        from { opacity: 0; transform: translateY(100%); }
        to { opacity: 1; transform: translateY(0); }
      }
      @media (max-width: 600px) {
        .popup-overlay {
          align-items: flex-end;
          padding: 0;
        }
        .popup-content {
          max-width: 100%;
          border-radius: var(--ha-dialog-border-radius, 28px) var(--ha-dialog-border-radius, 28px) 0 0;
          padding: 18px 20px calc(22px + env(safe-area-inset-bottom, 0px));
          animation: petSheetSlideUp var(--m3-spatial-default);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        *,
        *::before,
        *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
        }
      }
    `;
  }
}
// --- VISUAL UI CONFIGURATION EDITOR ---
class PassablePetCardEditor extends LitElement {
  static get properties() {
    return {
      hass: {},
      _config: {},
      _advancedOpen: { type: Boolean },
    };
  }

  constructor() {
    super();
    this._advancedOpen = false;
  }

  setConfig(config) {
    this._config = config || {};
  }

  _valueChanged(ev) {
    if (!this._config || !this.hass) return;
    const target = ev.target;
    const configValue = target.configValue || target.getAttribute("configValue");
    if (!configValue) return;

    const value = ev.detail && ev.detail.value !== undefined ? ev.detail.value : target.value;
    if (this._config[configValue] === value) return;

    let newConfig = { ...this._config };
    if (value === "" || value === undefined || value === null) {
      delete newConfig[configValue];
    } else {
      newConfig[configValue] = value;
    }

    this._config = newConfig;
    this.dispatchEvent(
      new CustomEvent("config-changed", { detail: { config: this._config } })
    );
  }

  _renderEntityPicker(configValue, label, domainFilter = null, helpText = "") {
    const currentValue = this._config[configValue] || "";
    return html`
      <div class="option-row">
        <label class="label">${label}</label>
        <ha-entity-picker
          .hass=${this.hass}
          .value=${currentValue}
          .configValue=${configValue}
          .includeDomains=${domainFilter}
          @value-changed=${this._valueChanged}
          allow-custom-entity
        ></ha-entity-picker>
        ${helpText ? html`<span class="help-text">${helpText}</span>` : ""}
      </div>
    `;
  }

  render() {
    if (!this.hass) return html``;

    return html`
      <div class="card-config">
        <!-- BASIC CONFIGURATION -->
        <div class="option-row">
          <label class="label">Pet Name (Title)</label>
          <input
            class="input-text"
            .value=${this._config.title || ""}
            .configValue=${"title"}
            @input=${this._valueChanged}
            placeholder="Auto-discovered (e.g. Hudson)"
          />
        </div>

        <div class="option-row">
          <label class="label">Subtitle (Breed / Description)</label>
          <input
            class="input-text"
            .value=${this._config.subtitle || ""}
            .configValue=${"subtitle"}
            @input=${this._valueChanged}
            placeholder="e.g. Golden Retriever"
          />
        </div>

        ${this._renderEntityPicker(
          "entity",
          "Primary Pet Tracker",
          ["device_tracker"],
          "Select the collar tracker (e.g. device_tracker.hudson_tracker) to auto-discover all entities!"
        )}

        <div class="option-row">
          <label class="label">Daily Step Goal</label>
          <input
            class="input-text"
            type="number"
            .value=${this._config.step_goal || 15000}
            .configValue=${"step_goal"}
            @input=${this._valueChanged}
            placeholder="15000"
          />
        </div>

        <div class="option-row">
          <label class="label">Distance Unit</label>
          <select
            class="input-select"
            .value=${this._config.distance_unit || "auto"}
            .configValue=${"distance_unit"}
            @change=${this._valueChanged}
          >
            <option value="auto">Auto (from sensor)</option>
            <option value="km">Kilometers (km)</option>
            <option value="mi">Miles (mi)</option>
          </select>
        </div>

        <div class="option-row">
          <label class="label">Item Click Behavior</label>
          <select
            class="input-select"
            .value=${this._config.detail_mode === "popup" ? "popup" : "expand"}
            .configValue=${"detail_mode"}
            @change=${this._valueChanged}
          >
            <option value="expand">Expand Inline (Best for Phones)</option>
            <option value="popup">Open Popup (Best for Wall Dashboards)</option>
          </select>
        </div>

        <div class="option-row">
          <label class="label">Custom Avatar Photo URL (Optional)</label>
          <input
            class="input-text"
            .value=${this._config.image || ""}
            .configValue=${"image"}
            @input=${this._valueChanged}
            placeholder="https://... or /local/pet.jpg (leave blank for Fi avatar)"
          />
        </div>

        <!-- ADVANCED ENTITY OVERRIDES -->
        <div
          class="accordion-header"
          @click=${() => { this._advancedOpen = !this._advancedOpen; this.requestUpdate(); }}
        >
          <span>Manual Entity Overrides (Optional)</span>
          <ha-icon icon="${this._advancedOpen ? "mdi:chevron-up" : "mdi:chevron-down"}"></ha-icon>
        </div>

        ${this._advancedOpen
          ? html`
              <div class="accordion-content">
                ${this._renderEntityPicker("battery", "Collar Battery Sensor", ["sensor"])}
                ${this._renderEntityPicker("charging", "Collar Charging Sensor", ["binary_sensor"])}
                ${this._renderEntityPicker("light", "Collar LED Light", ["light"])}
                ${this._renderEntityPicker("lost_mode", "Lost Mode Select", ["select"])}
                ${this._renderEntityPicker("activity_type", "Activity Type Sensor", ["sensor"])}
                ${this._renderEntityPicker("place_name", "Current Place Name Sensor", ["sensor"])}
                ${this._renderEntityPicker("place_address", "Current Place Address Sensor", ["sensor"])}
                ${this._renderEntityPicker("connected_to", "Connected To Sensor", ["sensor"])}
                ${this._renderEntityPicker("daily_steps", "Daily Steps Sensor", ["sensor"])}
                ${this._renderEntityPicker("daily_distance", "Daily Distance Sensor", ["sensor"])}
                ${this._renderEntityPicker("daily_sleep", "Daily Sleep Sensor", ["sensor"])}
                ${this._renderEntityPicker("daily_nap", "Daily Nap Sensor", ["sensor"])}
              </div>
            `
          : ""}
      </div>
    `;
  }

  static get styles() {
    return css`
      .card-config {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 8px 0;
        font-family: var(--ha-font-family-body, var(--font-family, inherit));
      }
      .option-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .label {
        font-size: 12px;
        font-weight: 600;
        color: var(--md-sys-color-on-surface, var(--primary-text-color));
      }
      .help-text {
        font-size: 11px;
        color: var(--md-sys-color-on-surface-variant, var(--secondary-text-color));
        margin-top: 2px;
      }
      .input-text, .input-select {
        width: 100%;
        min-height: 44px;
        padding: 10px 14px;
        border-radius: var(--md-sys-shape-corner-extra-small, 4px);
        border: 1px solid var(--md-sys-color-outline, var(--divider-color, #79747e));
        background: transparent;
        color: var(--md-sys-color-on-surface, var(--primary-text-color));
        font-size: 14px;
        box-sizing: border-box;
        transition: border-color 0.15s ease, border-width 0.15s ease;
      }
      .input-text:focus, .input-select:focus,
      .input-text:focus-visible, .input-select:focus-visible {
        outline: none;
        border-color: var(--md-sys-color-primary, var(--primary-color));
        border-width: 2px;
        padding: 9px 13px;
      }
      .accordion-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 14px;
        background: var(--md-sys-color-surface-container, var(--card-background-color, rgba(128, 128, 128, 0.06)));
        border: 1px solid var(--md-sys-color-outline-variant, var(--divider-color, rgba(128, 128, 128, 0.2)));
        border-radius: var(--md-sys-shape-corner-large, 16px);
        color: var(--md-sys-color-on-surface, var(--primary-text-color));
        cursor: pointer;
        font-weight: 600;
        font-size: 13px;
        margin-top: 6px;
      }
      .accordion-content {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 10px 4px;
      }
    `;
  }
}

// Define custom elements
if (!customElements.get("passable-pet-card")) customElements.define("passable-pet-card", PassablePetCard);
if (!customElements.get("passable-pet-card-editor")) customElements.define("passable-pet-card-editor", PassablePetCardEditor);
