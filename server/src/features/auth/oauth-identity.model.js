import { make, ref } from "../../shared/model.js";
export const OAuthIdentity = make(
  "OAuthIdentity",
  "oauth_identities",
  {
    userId: ref("User"),
    provider: { type: String, enum: ["google"], required: true },
    providerSubject: { type: String, required: true },
    providerEmail: { type: String, required: true },
  },
  [
    [{ provider: 1, providerSubject: 1 }, { unique: true }],
    [{ userId: 1, provider: 1 }, { unique: true }],
  ],
);
