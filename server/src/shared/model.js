import mongoose from "mongoose";
const { Schema } = mongoose;
export const ref = (model, required = true) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required,
});
export const make = (name, collection, fields, indexes = []) => {
  const schema = new Schema(fields, {
    timestamps: true,
    collection,
    strict: "throw",
  });
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema);
};
