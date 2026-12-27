import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createAccount } from "../github/client.js";
import { chooseRepo } from "./choose-repo.js";

function fakeAccount(names: string[]) {
  const queries: string[] = [];
  const client = {
    callTool: async (call: { name: string; arguments: { query?: string } }) => {
      if (call.arguments.query) queries.push(call.arguments.query);
      const reply =
        call.name === "get_me"
          ? { login: "luiz" }
          : { items: names.map((name) => ({ full_name: `luiz/${name}`, private: name === "shop" })) };
      return { content: [{ type: "text", text: JSON.stringify(reply) }] };
    },
  };
  return { account: createAccount(client as unknown as Client), queries };
}

const answers = (...list: string[]) => async () => list.shift() ?? assert.fail("Asked too many times");

test("chooses by number, by name and by full name", async () => {
  const { account, queries } = fakeAccount(["api", "shop", "shop-admin"]);
  assert.equal(await chooseRepo(account, undefined, answers("2")), "luiz/shop");
  // After filtering, the numbers refer to the filtered list.
  assert.equal(await chooseRepo(account, undefined, answers("SHOP", "2")), "luiz/shop-admin");
  assert.equal(await chooseRepo(account, undefined, answers("acme/app")), "acme/app");
  assert.match(queries[0], /user:luiz\b/);
});

test("asks again when the answer matches nothing", async () => {
  const { account } = fakeAccount(["api", "shop"]);
  assert.equal(await chooseRepo(account, undefined, answers("9", "0", "nope", "1")), "luiz/api");
});

test("an empty answer uses the preferred repository or quits", async () => {
  const { account } = fakeAccount(["api"]);
  assert.equal(await chooseRepo(account, "acme/app", answers("")), "acme/app");
  assert.equal(await chooseRepo(account, undefined, answers("")), null);
});

test("a number that is not shown does not choose a hidden repository", async () => {
  const { account } = fakeAccount(Array.from({ length: 20 }, (_, index) => `repo${index + 1}`));
  // "16" is not on the list, so it filters by name.
  assert.equal(await chooseRepo(account, undefined, answers("16", "1")), "luiz/repo16");
});
