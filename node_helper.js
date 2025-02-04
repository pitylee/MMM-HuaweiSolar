"use strict";
/* Magic Mirror
 * Node Helper: MMM-HuaweiSolar
 *
 * By Beh (hello@beh.wtf)
 * MIT Licensed.
 */

const NodeHelper = require("node_helper");
const HuaweiSolarFetcher = require("./HuaweiSolarFetcher").HuaweiSolarFetcher;

module.exports = NodeHelper.create({
    initialize: async function (config) {
        if (typeof this.fetcher === "undefined") {
            this.fetcher = new HuaweiSolarFetcher(config);

            this.fetcher.on("DATA", (data) => {
                this.sendSocketNotification("MMM-HuaweiSolar_DATA", data);
            });

            this.fetcher.on("ERROR", (error_string) => {
                this.sendSocketNotification("MMM-HuaweiSolar_ERROR", error_string);
            });

            this.fetcher.run();
            this.sendSocketNotification("MMM-HuaweiSolar_INITIALIZED");
        }
    },

    stop: function () {
        this.fetcher.disconnect();
    },

    socketNotificationReceived: function (notification, payload) {
        if (notification === "MMM-HuaweiSolar_INIT") {
            this.initialize(payload);
        }
    },
});
