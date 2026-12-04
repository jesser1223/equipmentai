import { isConfiguredOwner } from "../lib/owner";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

process.env.OWNER_USER_ID = "owner-123";
assert(isConfiguredOwner("owner-123") === true, "matching owner id");
assert(isConfiguredOwner("other-user") === false, "other user denied");
assert(isConfiguredOwner(undefined) === false, "missing user denied");

delete process.env.OWNER_USER_ID;
assert(isConfiguredOwner("owner-123") === false, "missing config denies access");

process.env.OWNER_USER_ID = "";
assert(isConfiguredOwner("owner-123") === false, "blank config denies access");

process.env.OWNER_USER_ID = "";
process.env.OWNER_EMAILS = "Boss@Example.com, second@example.com";
assert(isConfiguredOwner("any-id", "boss@example.com") === true, "owner email matches, any case");
assert(isConfiguredOwner("any-id", " SECOND@example.com ") === true, "second owner email matches");
assert(isConfiguredOwner("any-id", "someone@example.com") === false, "other email denied");
assert(isConfiguredOwner("any-id") === false, "no email denied");
process.env.OWNER_EMAILS = "";
assert(isConfiguredOwner("any-id", "boss@example.com") === false, "blank email list denies access");

console.log("owner auth tests passed");
