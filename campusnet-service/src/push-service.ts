import { connect } from "node:http2";
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
export type PushMessage = { id: string; token: string; environment: string; count: number };
export class ApnsSender {
  private readonly key: KeyObject | null;
  private jwt = "";
  private signedAt = 0;
  constructor(
    private readonly config = {
      keyPath: process.env.APNS_KEY_PATH,
      keyId: process.env.APNS_KEY_ID,
      teamId: process.env.APNS_TEAM_ID,
      topic: process.env.APNS_TOPIC ?? "com.vladimirlezhnev.campusplus",
    },
  ) {
    this.key = config.keyPath && config.keyId && config.teamId ? createPrivateKey(readFileSync(config.keyPath)) : null;
  }
  get ready(): boolean {
    return Boolean(this.key);
  }
  async send(message: PushMessage): Promise<"sent" | "invalid" | "retry"> {
    if (!this.key) return "retry";
    const now = Math.floor(Date.now() / 1000);
    if (now - this.signedAt > 3000) {
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const input = `${encode({ alg: "ES256", kid: this.config.keyId })}.${encode({ iss: this.config.teamId, iat: now })}`;
      this.jwt = `${input}.${sign("sha256", Buffer.from(input), { key: this.key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
      this.signedAt = now;
    }
    return new Promise((resolve) => {
      const client = connect(
        message.environment === "development" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com",
      );
      let done = false;
      const finish = (outcome: "sent" | "invalid" | "retry") => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        client.destroy();
        resolve(outcome);
      };
      const timer = setTimeout(() => finish("retry"), 15_000);
      client.on("error", () => finish("retry"));
      const req = client.request({
        ":method": "POST",
        ":path": `/3/device/${message.token}`,
        authorization: `bearer ${this.jwt}`,
        "apns-topic": this.config.topic,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-id": message.id,
        "apns-collapse-id": "exam-results",
        "apns-expiration": String(now + 86_400),
      });
      let status = 0,
        body = "";
      req.on("response", (headers) => {
        status = Number(headers[":status"]);
      });
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("error", () => finish("retry"));
      req.on("end", () => {
        let reason = "";
        try {
          reason = JSON.parse(body).reason ?? "";
        } catch {
          /* non-JSON error */
        }
        finish(
          status === 200
            ? "sent"
            : status === 410 || ["BadDeviceToken", "DeviceTokenNotForTopic", "Unregistered"].includes(reason)
              ? "invalid"
              : "retry",
        );
      });
      req.end(
        JSON.stringify({
          aps: {
            alert: {
              title: "New exam results",
              body: `${message.count === 1 ? "An exam result has" : `${message.count} exam results have`} been published or updated. Open Results to view.`,
            },
            sound: "default",
          },
          url: "campusplus://study?view=results&section=exams",
        }),
      );
    });
  }
}
