/**
 * Domain validation for profile bodies: the contract checks the shape, and
 * `parseProfileInput` checks controlled values (age ranges, genders, topic
 * slugs, daily-goal bounds, goal paths) against the server's registries.
 */
import { ApiError } from "@/lib/errors/api-error";
import { parseProfileInput, type ProfileInput } from "@/lib/profile/schema";

export function requireProfileInput(body: Record<string, unknown>): ProfileInput {
  const parsed = parseProfileInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.error);
  return parsed.value;
}
