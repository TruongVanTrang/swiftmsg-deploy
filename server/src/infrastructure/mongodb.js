import mongoose from "mongoose";
import { models } from "../models.js";
export async function connectDatabase(uri) {
  if (!uri) throw new Error("MONGODB_URI is required");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(models.map((model) => model.init()));
}
