import { createHash } from "node:crypto";

export class BugDeduplicator {
  /**
   * Generates a bug fingerprint by hashing error code, failed selector and taskId.
   */
  static generateFingerprint(errorCode: string, failedSelector: string | null, taskId: string): string {
    const selector = failedSelector || "none";
    const data = `${errorCode}:${selector}:${taskId}`;
    return createHash("md5").update(data).digest("hex");
  }

  /**
   * Checks if a bug already exists in a given list of open bugs based on fingerprint.
   */
  static findDuplicate(fingerprint: string, openBugs: Array<{ fingerprint: string; id: string }>): string | null {
    const dup = openBugs.find(b => b.fingerprint === fingerprint);
    return dup ? dup.id : null;
  }
}
