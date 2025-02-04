const DataType = {
    U16: "uint16",
    S16: "sint16",
    U32: "uint32",
    S32: "sint32",
    STRING: "string",
    MLD: "multiple_bytes",
    BITFIELD16: "bitfield16",
    BITFIELD32: "bitfield32"
};

class Register {
    constructor(address, length, dataType){
        this.address = address;
        this.length = length;
        this.dataType = dataType;
    }

    convertData(data) {
        switch (this.dataType) {
            case DataType.U16:
                return data[0];
            case DataType.S16:
                return data[0] > 0x7FFF ? data[0] - 0x10000 : data[0];
            case DataType.U32:
                return (data[0] << 16) | data[1];
            case DataType.S32:
                const value = (data[0] << 16) | data[1];
                return value > 0x7FFFFFFF ? value - 0x100000000 : value;
            case DataType.STRING:
                return String.fromCharCode(...data).replace(/\x00+$/, ''); // Remove null terminators
            case DataType.BITFIELD16:
                return data[0].toString(2).padStart(16, '0');
            case DataType.BITFIELD32:
                return ((data[0] << 16) | data[1]).toString(2).padStart(32, '0');
            case DataType.MLD:
                return data; // Assuming multiple bytes data needs no transformation
            default:
                throw new Error(`Unsupported data type: ${this.dataType}`);
        }
    }    
}

module.exports = {
    Register,
    DataType
}