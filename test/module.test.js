"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const nunjucks = require("nunjucks");

// Load the front-end module definition with a stubbed MagicMirror Module global
let definition = null;
global.Module = { register: (name, def) => { definition = { name, ...def }; } };
global.Log = { info: () => {} };
require("../MMM-HuaweiSolar.js");

const translations = require("../translations/en.json");
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(path.join(__dirname, "..")));

function instance(config = {}) {
    const sent = [];
    const module = Object.create(definition);
    module.name = "MMM-HuaweiSolar";
    module.config = { ...definition.defaults, ...config, showData: { ...definition.defaults.showData, ...(config.showData || {}) } };
    module.data = {};
    module.updateDom = () => {};
    module.translate = (key) => translations[key] ?? key;
    module.sendNotification = (notification, payload) => sent.push([notification, payload]);
    module.sendSocketNotification = () => {};
    module.sent = sent;
    module.start();
    return module;
}

function render(module) {
    return env.render("MMM-HuaweiSolar.njk", module.getTemplateData()).replace(/\s+/g, " ");
}

const now = () => Math.floor(Date.now() / 1000);
const payload = (over = {}) => ({
    battery: { batteryState: "BATTERY_RUNNING", batterySoc: 55, batteryChargeDischargePower: 1500 },
    inverter: { inverterState: "INVERTER_RUNNING", activePower: 2400 },
    powerMeter: { activePower: -300 },
    timestamps: { battery: { batterySoc: now() }, inverter: { activePower: now() } },
    ...over,
});

test("default config draws the module; hidden: true draws nothing", () => {
    const shown = instance();
    shown.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload());
    assert.match(render(shown), /huawei-solar-wrapper/);
    assert.match(render(shown), /55%/);

    const hidden = instance({ hidden: true });
    hidden.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload());
    assert.equal(render(hidden).trim(), "");
});

test("0 W and 0 % are shown as values, a missing reading gets the placeholder", () => {
    const module = instance({ placeholder: "n/a" });
    module.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload({
        battery: { batteryState: "BATTERY_RUNNING", batterySoc: 0, batteryChargeDischargePower: 0 },
        inverter: { inverterState: "INVERTER_STANDBY", activePower: 0 },
        powerMeter: {},
    }));
    const html = render(module);
    assert.match(html, /0%/);
    assert.equal((html.match(/> 0 W </g) || []).length, 2, html);
    assert.equal((html.match(/n\/a/g) || []).length, 1, html);
});

test("0 W is still broadcast to MMM-EnergyMonitor", () => {
    const module = instance({ broadcastBatteryPower: true, broadcastGridPower: true });
    module.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload({
        battery: { batteryChargeDischargePower: 0 }, inverter: { activePower: 0 },
    }));
    assert.deepEqual(module.sent, [
        ["MMM-EnergyMonitor_ENERGY_STORAGE_POWER_UPDATE", 0],
        ["MMM-EnergyMonitor_GRID_POWER_UPDATE", 0],
    ]);
});

test("loading is shown before the first data, an error is shown even after the helper started", () => {
    const module = instance();
    assert.match(render(module), /Loading/);

    module.socketNotificationReceived("MMM-HuaweiSolar_INITIALIZED");
    module.socketNotificationReceived("MMM-HuaweiSolar_ERROR", "MODBUS_CONNECT_ERROR");
    assert.match(render(module), new RegExp(translations.MODBUS_CONNECT_ERROR));
    assert.doesNotMatch(render(module), /<table>/);

    // the next data clears the error
    module.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload());
    assert.doesNotMatch(render(module), new RegExp(translations.MODBUS_CONNECT_ERROR));
    assert.match(render(module), /<table>/);
});

test("last update is the age of the oldest reading, and shows without the power meter block", () => {
    const module = instance({ showData: { powerMeter: false } });
    const at = 1_800_000_000_000;
    const s = at / 1000;
    assert.equal(module.getLastUpdateTimestamp({ a: { x: s - 5 }, b: { y: s - 125 } }, at), "2m 5s ago");
    assert.equal(module.getLastUpdateTimestamp({ a: { x: s - 60 } }, at), "1m 0s ago");
    assert.equal(module.getLastUpdateTimestamp({ a: { x: s - 59 } }, at), "59s ago");
    assert.equal(module.getLastUpdateTimestamp({ a: { x: s } }, at), null);
    assert.equal(module.getLastUpdateTimestamp(undefined, at), null);

    module.socketNotificationReceived("MMM-HuaweiSolar_DATA", payload({ timestamps: { battery: { batterySoc: now() - 30 } } }));
    assert.match(render(module), /3\ds ago/);
});
