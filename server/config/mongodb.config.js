import "dotenv/config";
import mongoose from "mongoose";

export const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose;
    }

    const pass = process.env.MONGODB_PASS;
    const dbName = "vividMusic";
    const uri =
        process.env.MONGODB_URI ||
        `mongodb+srv://AdwaithAnandSR:${pass}@cluster0.8os2c.mongodb.net/${dbName}?retryWrites=true&w=majority&appName=Cluster0`;

    if (!process.env.MONGODB_URI && !pass) {
        throw new Error("Missing MONGODB_URI or MONGODB_PASS environment variable");
    }

    try {
        await mongoose.connect(uri);
        console.log("connected to mongodb: ", dbName);

        if (!process.env.VERCEL) {
            const stats = await mongoose.connection.db.stats();
            const dataSizeMB = stats.dataSize / 1024 / 1024;
            const indexSizeMB = stats.indexSize / 1024 / 1024;
            const totalUsedMB = dataSizeMB + indexSizeMB;
            const remainingMB = 500 - totalUsedMB;

            console.log(`Data size: ${dataSizeMB.toFixed(2)} MB`);
            console.log(`Index size: ${indexSizeMB.toFixed(2)} MB`);
            console.log(`Total used: ${totalUsedMB.toFixed(2)} MB`);
            console.log(
                `Remaining free storage (out of 512 MB): ${remainingMB.toFixed(2)} MB`
            );
        }
        return mongoose;
    } catch (error) {
        console.error("error connecting database:", error);
        throw error;
    }
};

export default mongoose;
