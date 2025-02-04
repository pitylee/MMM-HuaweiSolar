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
            currentData: {
                ...this.currentData,
            },
            lastUpdateTimestamp: this.lastUpdateTimestamp,

            translate: this.translate.bind(this),
            getWattString: this.getWattString.bind(this),
        };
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

    getLastUpdateTimestamp: function (timestamps) {
        const timestampNow = Math.floor(Date.now() / 1000); // Current time in SECONDS
        let smallestNegative = null;
    
        Object.keys(timestamps).forEach((key) => {
            Object.values(timestamps[key]).forEach((timestamp) => {
                if (typeof timestamp === "number" && !isNaN(timestamp)) {
                    // Track smallest negative
                    if (smallestNegative === null || timestamp > smallestNegative) {
                        smallestNegative = timestamp - timestampNow;
                    }
                }
            });
        });

        if (smallestNegative === null || smallestNegative === 0) {
            return null;
        }
    
        // Format smallest negative value as minutes + seconds
        return Math.floor(Math.abs(smallestNegative)) > 60 ?
                `${Math.floor(Math.abs(smallestNegative) / 60)}m ${Math.abs(smallestNegative) % 60}s ago` :
                `${Math.floor(Math.abs(smallestNegative))}s ago`;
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
            if (this.config.broadcastBatteryPower && payload?.battery?.batteryChargeDischargePower) {
                this.sendNotification("MMM-EnergyMonitor_ENERGY_STORAGE_POWER_UPDATE", payload.battery.batteryChargeDischargePower);
            }

            if (this.config.broadcastGridPower && payload?.inverter?.activePower) {
                this.sendNotification("MMM-EnergyMonitor_GRID_POWER_UPDATE", payload.inverter.activePower);
            }

            this.error = null;
            this.currentData = payload;
            this.lastUpdateTimestamp = this.getLastUpdateTimestamp(payload?.timestamps);
            this.updateDom();
        }
    },
});
