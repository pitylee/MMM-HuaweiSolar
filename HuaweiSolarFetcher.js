"use strict";
const EventEmitter = require("events");
const ModbusRTU = require("modbus-serial");
const Register = require("./Register").Register;
const DataType = require("./Register").DataType;

// Source: https://support.huawei.com/supportgateway/view/v1/enterprise/doc/main-content?nid=EDOC1100387581&partNo=k004
const Registers = {
    inverter: {
        inverterState: new Register(32089, 1, DataType.U16), // Inverter Device Status
        activePower: new Register(32080, 2, DataType.S32), // Inverter active power
    },
    battery: {
        batteryState: new Register(37762, 1, DataType.U16), // Battery Running Status
        batterySoc: new Register(37004, 1, DataType.U16), // Battery SOC
        batteryChargeDischargePower: new Register(37001, 2, DataType.S32), // Battery charge/discharge power
    },
    powerMeter: {
        activePower: new Register(37113, 2, DataType.S32),
    },
};

const State = {
    INIT: "MODBUS_INIT",
    IDLE: "MODBUS_IDLE",
    NEXT: "MODBUS_NEXT",
    READ_SUCCESS: "MODBUS_READ_SUCCESS",
    READ_ERROR: "MODBUS_READ_ERROR",
    CONNECT_SUCCESS: "MODBUS_CONNECT_SUCCESS",
    CONNECT_ERROR: "MODBUS_CONNECT_ERROR",
    DISCONNECTED: "MODBUS_DISCONNECTED"
};

const InverterState = {
    BUSY: 0x0100,
    STANDBY: [0x0000, 0x0304, 0x0305, 0x0306, 0x0307, 0x0308, 0xA000, 0x0001, 0x0002, 0x0003],
    RUNNING: [0x0401, 0x0402, 0x0403, 0x0404, 0x0405, 0x0500, 0x0501, 0x0600, 0x0700, 0x0800, 0x0900, 0x0A00, 0x0200, 0x0201, 0x0202, 0x0203],
    ERROR: [0x0300, 0x0301, 0x0302, 0x0303],
    CHARGE: 0x0A00,
    DISCHARGE: 0x0203, // Example value
    PASSIVE: 0x0004, // Example value
    ISLANDING: 0x0005, // Example value
};

const BatteryState = {
    OFFLINE: 0,
    STANDBY: 1,
    RUNNING: 2,
    FAULT: 3,
    SLEEP: 4,
};

class HuaweiSolarFetcher extends EventEmitter {
    constructor(config) {
        super();
        this.configDebug = config.debug;
        this.showData = config.showData;
        this.data = {timestamps:{}};
        this.timeout = 10000;
        this.retryDelay = 5000;
        this.nextDelay = 1500;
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
            this.log("Connected.");
        } catch (error) {
            this.state = State.CONNECT_ERROR;
            this.emit("ERROR", State.CONNECT_ERROR);
            this.error(`Connection error: ${error.message}`);

            // Wait before retrying connection
            await new Promise(resolve => setTimeout(resolve, this.timeout));
        }
    }

    async disconnect() {
        await this.client.close(() => {
            this.log("Connection closed.");
        });
    }

    async readRegisterWithRetry(register, retries = 2) {
        for (let i = 0; i < retries; i++) {
            try {
                // Workaround for Unexpected data error, expected x got x
                // modules/MMM-HuaweiSolar/node_modules/modbus-serial/index.js#L364
                // if (Number(address) !== Number(transaction.nextAddress) || Number(code) !== Number(transaction.nextCode)) {

                this.debug(`address=${register.address}, length=${register.length}, attempt=${i + 1}`);

                const response = await this.client.readHoldingRegisters(register.address, register.length);
        
                this.debug(`Full Modbus response: ${JSON.stringify(response)}`);
    
                let data = response.data;
        
                if (!data || data.length === 0) {
                    throw new Error("Empty response from Modbus device.");
                }
    
                if (!Array.isArray(data)) {
                    data = [data];
                }
    
                // Log and proceed instead of throwing if length mismatch
                if (data.length !== register.length) {
                    this.log(`Warning: Expected ${register.length}, but got ${data.length}. Proceeding anyway.`);
                }
    
                return register.convertData(data);
            } catch (error) {
                if (i === retries - 1) {
                    continue; // Stop retries
                }

                if (error.message.includes("Port Not Open") || error.message.includes("Timed out")) {
                    this.state = State.DISCONNECTED;  // New state to prevent repeated bad reads
                    // i--;
                } else {
                    this.error(`Modbus read error (attempt ${i + 1}): ${error.message}`);
                    throw error;
                }
            }

            // Wait before next read
            await new Promise(resolve => setTimeout(resolve, this.nextDelay));
        }
    }
    
    async readData() {
        try {
            for (const type of Object.keys(this.showData)) {
                if (this.showData[type] === false) continue; // Skip if data hidden
                if (!Registers[type]) continue; // Skip if type does not exist
                if (!this.data[type]) this.data[type] = {}; // Initialize this.data[type]
                if (!this.data?.timestamps[type]) this.data.timestamps[type] = {}; // Initialize this.data.timestamps[type]
        
                for (const key of Object.keys(Registers[type])) {
                    if (typeof Registers[type][key] === 'undefined') {
                        continue;
                    }

                    const methodName = `get${key.charAt(0).toUpperCase() + key.slice(1)}Converter`;
            
                    this.debug(`--- Reading register: key=${key}, Registers[${type}][${key}], methodName=${methodName}`);
            
                    try {
                        const reg = await this.readRegisterWithRetry(Registers[type][key]);

                        // if (key === 'batterySoc') {
                        //     console.log({
                        //         reg,
                        //         data: (typeof this[methodName] === "function") ? this[methodName](reg) : reg
                        //     });
                        // }

                        if (typeof reg === 'undefined') {
                            throw new Error('Data from registry skipped because undefined is coming through.');
                        }

                        this.data[type][key] = (typeof this[methodName] === "function") ? this[methodName](reg) : reg;
                        this.data.timestamps[type][key] = Math.floor(Date.now() / 1000);
                        this.state = State.READ_SUCCESS;
                    } catch (innerError) {
                        // console.log({innerError}); // development debug only
                    }
                }
            }

            // console.log({data: JSON.stringify(this.data)}); // development debug only
            this.emit("DATA", this.data);
        } catch (error) {
            // console.log({error}); // development debug only
        
            this.state = State.READ_ERROR;
            this.emit("ERROR", State.READ_ERROR);
            // this.error(`Modbus read error: ${JSON.stringify(error)}`);

            // Wait before retrying read
            await new Promise(resolve => setTimeout(resolve, this.retryDelay));
        }
    }

    async run() {
        try {
            switch (this.state) {
                case State.INIT:
                    await this.connect();
                    break;

                case State.DISCONNECTED:
                    this.log('Reconnecting...');
                    await this.connect();
                    break;
    
                case State.NEXT:
                case State.CONNECT_SUCCESS:
                case State.READ_SUCCESS:
                    await this.readData();
                    break;
    
                case State.CONNECT_ERROR:
                    this.log("Reconnection failed. Waiting 10s before retrying.");
                    await new Promise(resolve => setTimeout(resolve, this.timeout));
                    this.state = State.DISCONNECTED; // Ensure we retry connection
                    break;
    
                case State.READ_ERROR:
                    if (this.client.isOpen) {
                        this.state = State.NEXT;
                    } else {
                        this.state = State.DISCONNECTED;
                    }
                    break;

                default:
                    break;
            }
        } catch (error) {
            this.error(`Error in run loop: ${error.message}`);
        } finally {
            setTimeout(() => this.run(), this.updateInterval);
        }
    }

    getInverterStateConverter(state) {
        // Create a lookup table for the most straightforward states
        const States = {
            [InverterState.BUSY]: "INVERTER_BUSY",
            [InverterState.CHARGE]: "INVERTER_CHARGE",
            [InverterState.DISCHARGE]: "INVERTER_DISCHARGE",
            [InverterState.PASSIVE]: "INVERTER_PASSIVE",
            [InverterState.ISLANDING]: "INVERTER_ISLANDING",
        };
    
        // Check if the state is in the lookup table
        if (States[state]) {
            return States[state];
        }
    
        // Handle range-based states (arrays)
        if (InverterState.STANDBY.includes(state)) {
            return "INVERTER_STANDBY";
        }
        if (InverterState.RUNNING.includes(state)) {
            return "INVERTER_RUNNING";
        }
        if (InverterState.ERROR.includes(state)) {
            return "INVERTER_ERROR";
        }
    
        // Return "INVERTER_UNKNOWN" if no match
        return "INVERTER_UNKNOWN";
    }

    getBatteryStateConverter(state) {
        const stateKey = Object.keys(BatteryState).find(key => BatteryState[key] === state);
        return stateKey ? `BATTERY_${stateKey}` : 'BATTERY_UNKNOWN';
    }

    getBatterySocConverter(batterySoc) {
        // Ensure batterySoc is valid (numeric, not NaN, and capped at 100)
        if (typeof batterySoc !== 'number' || isNaN(batterySoc)) {
            return 0; // Return 0 if not defined or not numeric
        }

        if (Number.isInteger(batterySoc) && batterySoc > 100) {
            batterySoc = batterySoc / 10; // Normalize if greater than 100 (e.g., 890 -> 89)
        }

        return Math.min(batterySoc, 100); // Cap the value at 100 if it's greater than 100
    }

    log(msg) {
        console.log(`[HuaweiSolar Data Fetcher (ID: ${this.clientId})] ${msg}`);
    }

    debug(msg) {
        if (this.configDebug === true) {
            console.debug(`[HuaweiSolar Data Fetcher (ID: ${this.clientId})] ${msg}`);
        }
    }

    error(msg) {
        console.error(`[HuaweiSolar Data Fetcher (ID: ${this.clientId})] ${msg}`);
    }
}

module.exports = {
    HuaweiSolarFetcher,
};
