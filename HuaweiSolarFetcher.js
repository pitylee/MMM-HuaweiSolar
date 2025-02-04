"use strict";
const EventEmitter = require("events");
const ModbusRTU = require("modbus-serial");
const Register = require("./Register").Register;
const DataType = require("./Register").DataType;

// Source: https://community.symcon.de/t/modbus-aus-varta-stromspeicher/51144/5
const Registers = {
    // NUM_BATTERY_MODULES: new Register(1064, 1, DataType.UINT16),
    STATE: new Register(32089, 1, DataType.UINT16),
    SOC: new Register(37004, 1, DataType.UINT16),
    INSTALLED_CAPACITY: new Register(37758, 2, DataType.UINT32),
    GRID_POWER: new Register(32082, 2, DataType.SINT32),
    ACTIVE_POWER: new Register(32080, 2, DataType.SINT32),
};

const State = {
    INIT: "MODBUS_INIT",
    IDLE: "MODBUS_IDLE",
    NEXT: "MODBUS_NEXT",
    READ_SUCCESS: "MODBUS_READ_SUCCESS",
    READ_ERROR: "MODBUS_READ_ERROR",
    CONNECT_SUCCESS: "MODBUS_CONNECT_SUCCESS",
    CONNECT_ERROR: "MODBUS_CONNECT_ERROR",
};

const BatteryState = {
    BUSY: 0x0100,
    STANDBY: [0x0000, 0x0304, 0x0305, 0x0306, 0x0307, 0x0308, 0xA000, 0x0001, 0x0002, 0x0003],
    RUN: ['A00', 0x0401, 0x0402, 0x0403, 0x0404, 0x0405, 0x0500, 0x0501, 0x0600, 0x0700, 0x0800, 0x0900, 0x0A00, 0x0200, 0x0201, 0x0202, 0x0203],
    ERROR: [0x0300, 0x0301, 0x0302, 0x0303],
    CHARGE: 0x0A00,
    DISCHARGE: 0x0203, // Example value
    PASSIVE: 0x0004, // Example value
    ISLANDING: 0x0005, // Example value
};

class HuaweiSolarFetcher extends EventEmitter {
    constructor(config) {
        super();
        this.timeout = 1000;
        this.updateInterval = config.updateInterval;
        this.clientId = config.clientId;
        this.port = config.port;
        this.ip = config.ip;

        this.client = new ModbusRTU();
        this.client.setID(this.clientId);
        this.client.setTimeout(this.timeout);

        this.state = State.INIT;
    }

    async connect() {
        try {
            await this.disconnect();

            await this.client.connectTCP(this.ip, { port: this.port });

            this.state = State.CONNECT_SUCCESS;

            this.log(`Connected.`);
        } catch (error) {
            this.state = State.CONNECT_ERROR;
            this.emit("ERROR", State.CONNECT_ERROR);

            this.log(`Connection error.`);
            console.log(error);
        }
    }

    async disconnect() {
      await this.client.close(() => {
          console.log("HuaweiSolarFetcher connection closed.");
      });
    }

    async readRegister(register) {
        this.log(JSON.stringify(register));
        const data = (await this.client.readHoldingRegisters(register.address, register.length)).data;
        this.log(JSON.stringify(data));
        return register.convertData(data);
    }

    async readData() {
        try {
            const batteryState = await this.readRegister(Registers.STATE);
            const batteryStateString = this.getBatteryStateString(batteryState);

            const data = {
                state: batteryStateString,
                soc: await this.readRegister(Registers.SOC),
                gridPower: await this.readRegister(Registers.GRID_POWER),
                activePower: await this.readRegister(Registers.ACTIVE_POWER),
            };

            this.emit("DATA", data);
            this.state = State.READ_SUCCESS;

            // this.log("Successfully read modbus data.");
        } catch (error) {
            this.state = State.READ_ERROR;
            this.emit("ERROR", State.READ_ERROR);

            this.log("Modbus read error:");
            this.log(JSON.stringify(error));
        }
    }

    async run() {
        switch (this.state) {
            case State.INIT:
                await this.connect();
                break;

            case State.NEXT:
                await this.readData();
                break;

            case State.CONNECT_SUCCESS:
                await this.readData();
                break;

            case State.CONNECT_ERROR:
                await this.connect();
                break;

            case State.READ_SUCCESS:
                await this.readData();
                break;

            case State.READ_ERROR:
                if (this.client.isOpen) {
                    this.state = State.NEXT;
                } else {
                    await this.connect();
                }
                break;

            default:
            // nothing to do, keep scanning until actionable case
        }

        setTimeout(() => {
            this.run();
        }, this.updateInterval);
    }

    getBatteryStateString(state) {
        if (state === BatteryState.BUSY) {
            return "BATTERY_BUSY";
        }
        if (BatteryState.STANDBY.includes(state)) {
            return "BATTERY_STANDBY";
        }
        if (BatteryState.RUN.includes(state)) {
            return "BATTERY_RUN";
        }
        if (BatteryState.ERROR.includes(state)) {
            return "BATTERY_ERROR";
        }
        if (state === BatteryState.CHARGE) {
            return "BATTERY_CHARGE";
        }
        if (state === BatteryState.DISCHARGE) {
            return "BATTERY_DISCHARGE";
        }
        if (state === BatteryState.PASSIVE) {
            return "BATTERY_PASSIVE";
        }
        if (state === BatteryState.ISLANDING) {
            return "BATTERY_ISLANDING";
        }
        return "BATTERY_UNKNOWN";
    }

    log(msg) {
        console.log(`[HuaweiSolar Data Fetcher (ID: ${this.clientId})] ${msg}`);
    }
}

module.exports = {
    HuaweiSolarFetcher,
};
