"use strict";
/* global Module */

/* Magic Mirror
 * Module: MMM-HuaweiSolar
 *
 * By Beh (hello@beh.wtf)
 * MIT Licensed.
 */

Module.register("MMM-HuaweiSolar", {
    defaults: {
        name: "MMM-HuaweiSolar",
        header: null,
        ip: "192.168.0.55",
        port: 502,
        clientId: 10,
        width: '270px',
        debug: false,
        colors: true,
        hidden: false,
        wattConversionOptions: {
            enabled: true,
            numDecimalDigits: 2,
        },
        showBatteryDisplay: false,
        showData: {
            table: true,
            iconsOnly: true,
            inverter: true,
            battery: true,
            powerMeter: true,
        },
        placeholder: '',
        broadcastBatteryPower: false,
        broadcastGridPower: false,
    },

    requiresVersion: "2.1.0", // Required version of MagicMirror

    start: function () {
        this.data.header = this.config.header;
        this.currentData = null;
        this.lastUpdates = null;
        this.scheduleTimer = null;
        this.loaded = false;
        this.error = null;

        // Set module language
        this.language = this.config?.language || 'en';

        this.sendSocketNotification("MMM-HuaweiSolar_INIT", this.config);

        Log.info(`${this.name} started using language: ${this.language}`);
    },

    getTemplate: function () {
        return 'MMM-HuaweiSolar.njk';
    },

    getTemplateData: function () {
        return {
            data: this.data,
            error: this.error,
            config: this.config,
            loaded: this.loaded,
            scheduleTimer: this.scheduleTimer,
            hasData: this.currentData !== null,
            currentData: {
                ...this.currentData,
            },
            lastUpdateTimestamp: this.lastUpdateTimestamp,

            translate: this.translate.bind(this),
            getWattString: this.getWattString.bind(this),
            hasValue: this.hasValue.bind(this),
        };
    },

    // A reading of 0 (0 W, 0 %) is a value; only a missing reading gets the placeholder
    hasValue: function (value) {
        return value !== undefined && value !== null && value !== '' && !Number.isNaN(value);
    },

    getWattString: function (value) {
        const wattConversionOptions = this.config.wattConversionOptions;
        if (!wattConversionOptions?.enabled) {
            return value;
        }

        if (Math.abs(value) > 1000) {
            return `${(value / 1000).toFixed(wattConversionOptions.numDecimalDigits)} KW`;
        }

        return `${value} W`;
    },

    // Age of the OLDEST reading on screen, so a value that stopped updating is not
    // hidden behind a fresher neighbour. Null when everything was read this second.
    getLastUpdateTimestamp: function (timestamps, now = Date.now()) {
        const timestampNow = Math.floor(now / 1000); // Current time in SECONDS
        let oldest = null;

        Object.values(timestamps || {}).forEach((group) => {
            Object.values(group || {}).forEach((timestamp) => {
                if (typeof timestamp === "number" && !isNaN(timestamp)) {
                    if (oldest === null || timestamp < oldest) {
                        oldest = timestamp;
                    }
                }
            });
        });

        if (oldest === null) {
            return null;
        }

        const age = Math.max(0, timestampNow - oldest);
        if (age === 0) {
            return null;
        }

        return age >= 60 ?
                `${Math.floor(age / 60)}m ${age % 60}s ago` :
                `${age}s ago`;
    },

    getStyles: function () {
        return [
            './MMM-HuaweiSolar/assets/css/style.css',
        ];
    },

    // Load translations files
    getTranslations: function () {
        return {
            en: 'translations/en.json',
            hu: 'translations/hu.json',
        };
    },

    // socketNotificationReceived from helper
    socketNotificationReceived: function (notification, payload) {
        if (notification === "MMM-HuaweiSolar_INITIALIZED") {
            this.loaded = true;
        }

        if (notification === "MMM-HuaweiSolar_ERROR") {
            this.error = payload;
            this.updateDom();
        }

        if (notification === "MMM-HuaweiSolar_DATA") {
            if (this.config.broadcastBatteryPower && this.hasValue(payload?.battery?.batteryChargeDischargePower)) {
                this.sendNotification("MMM-EnergyMonitor_ENERGY_STORAGE_POWER_UPDATE", payload.battery.batteryChargeDischargePower);
            }

            if (this.config.broadcastGridPower && this.hasValue(payload?.inverter?.activePower)) {
                this.sendNotification("MMM-EnergyMonitor_GRID_POWER_UPDATE", payload.inverter.activePower);
            }

            this.error = null;
            this.currentData = payload;
            this.lastUpdateTimestamp = this.getLastUpdateTimestamp(payload?.timestamps);
            this.updateDom();
        }
    },
});
