import { Bug } from "@atlas/core";

export class BugClassifier {
  /**
   * Classifies severity from low to critical based on the error message keywords.
   */
  static classifySeverity(errorMessage: string): Bug["severity"] {
    const error = errorMessage.toLowerCase();
    if (
      error.includes("auth") || 
      error.includes("login") || 
      error.includes("permission") || 
      error.includes("security") || 
      error.includes("denied")
    ) {
      return "critical";
    }
    if (
      error.includes("timeout") || 
      error.includes("timed out") || 
      error.includes("time out") || 
      error.includes("network") || 
      error.includes("refused") || 
      error.includes("failed to fetch")
    ) {
      return "high";
    }
    if (
      error.includes("assertion") || 
      error.includes("mismatch") || 
      error.includes("expected")
    ) {
      return "medium";
    }
    return "low";
  }

  /**
   * Calculates a bug impact score out of 100 based on weights:
   * impactScore = (severityWeight * 40) + (userFlowWeight * 30) + (frequencyWeight * 30)
   */
  static calculateImpactScore(
    severity: Bug["severity"],
    isCoreFlow: boolean = true,
    frequency: "always" | "often" | "sometimes" | "rarely" = "always"
  ): number {
    let severityWeight = 0.1;
    if (severity === "critical") severityWeight = 1.0;
    else if (severity === "high") severityWeight = 0.7;
    else if (severity === "medium") severityWeight = 0.4;

    const userFlowWeight = isCoreFlow ? 1.0 : 0.5;

    let frequencyWeight = 0.1;
    if (frequency === "always") frequencyWeight = 1.0;
    else if (frequency === "often") frequencyWeight = 0.6;
    else if (frequency === "sometimes") frequencyWeight = 0.3;

    const score = (severityWeight * 40) + (userFlowWeight * 30) + (frequencyWeight * 30);
    return Math.round(score);
  }
}
