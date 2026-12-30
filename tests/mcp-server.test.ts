import test from "node:test";
import assert from "node:assert/strict";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  BLOCKED_MCP_ACTIONS,
  McpExecutor,
  type McpBackend,
  type McpCommandInput,
} from "../src/lib/mcp/executor";
import { createTravelOsMcpServer } from "../src/lib/mcp/server";
import type { Snapshot, Task, Person } from "../src/lib/model";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const MEMBER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_TASK_ID = "33333333-3333-4333-8333-333333333333";
const OWN_TASK_ID = "44444444-4444-4444-8444-444444444444";

const people: Person[] = [
  {
    id: ADMIN_ID,
    version: 1,
    name: "Noufal Admin",
    email: "admin@egimu.test",
    role: "admin",
    status: "active",
    privileges: { sales: "edit", trips: "edit", finance: "edit", docs: "edit" },
  },
  {
    id: MEMBER_ID,
    version: 1,
    name: "Budi Sales",
    email: "budi@egimu.test",
    role: "member",
    status: "active",
    privileges: { sales: "edit", trips: "view", finance: "none", docs: "view" },
  },
];

const tasks: Task[] = [
  {
    id: OTHER_TASK_ID,
    version: 1,
    created_at: "2026-12-30T00:00:00Z",
    updated_at: "2026-12-30T00:00:00Z",
    title: "Budi personal task",
    description: "",
    status: "Assigned",
    assignee: MEMBER_ID,
    due: "2026-12-31",
    context: "internal",
    parent: null,
    completed_at: null,
    cancelled_at: null,
    created_by: ADMIN_ID,
  },
  {
    id: OWN_TASK_ID,
    version: 1,
    created_at: "2026-12-30T00:00:00Z",
    updated_at: "2026-12-30T00:00:00Z",
    title: "Admin own personal task",
    description: "",
    status: "Assigned",
    assignee: ADMIN_ID,
    due: "2026-12-31",
    context: "internal",
    parent: null,
    completed_at: null,
    cancelled_at: null,
    created_by: ADMIN_ID,
  },
];

function makeMockBackend() {
  const recordedCommands: McpCommandInput[] = [];
  const backend: McpBackend = {
    async snapshot(_view, filters = {}) {
      const filteredTasks =
        filters.assignee === "all"
          ? tasks
          : tasks.filter((t) => t.assignee === (filters.assignee || ADMIN_ID));
      return {
        user: people[0],
        people,
        invitations: [],
        journeys: [],
        tasks: filteredTasks,
        transactions: [],
        categories: [],
        timezone: "Asia/Jakarta",
        today: "2026-12-30",
        demo: false,
        totals: { moneyIn: "0", moneyOut: "0", net: "0" },
        cashRows: [],
        count: filteredTasks.length,
        taskCounts: {},
        reassignment: [],
      } as Snapshot;
    },
    async command(cmd) {
      recordedCommands.push(cmd);
      return "99999999-9999-4999-8999-999999999999";
    },
    async updateInvitation() {
      return "99999999-9999-4999-8999-999999999999";
    },
    async insights() {
      return { rows: [] };
    },
    async exportRows() {
      return [];
    },
    async shareManage() {
      return { links: [] };
    },
  };
  return { backend, recordedCommands };
}

async function callMcpJsonRpc(
  executor: McpExecutor,
  payload: Record<string, unknown>,
) {
  const server = createTravelOsMcpServer(executor);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const req = new Request("https://travelos.test/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(payload),
    });
    const res = await transport.handleRequest(req);
    assert.equal(res.status, 200);
    return (await res.json()) as Record<string, unknown>;
  } finally {
    await server.close();
  }
}

test("McpExecutor blocks all permanent destructive actions", async () => {
  const { backend } = makeMockBackend();
  const executor = new McpExecutor(
    {
      tokenId: "tok-1",
      userId: ADMIN_ID,
      clientId: "cli-1",
      clientName: "Claude",
      scope: "mcp",
      resource: null,
    },
    backend,
    "https://travelos.test",
  );

  for (const action of BLOCKED_MCP_ACTIONS) {
    await assert.rejects(
      () => executor.runCommand({ action }),
      /tidak diizinkan lewat MCP/,
    );
  }
});

test("MCP server lists full-app tools and supports admin personal task assignment by name while blocking edit/cancel on others' personal tasks", async () => {
  const { backend, recordedCommands } = makeMockBackend();
  const executor = new McpExecutor(
    {
      tokenId: "tok-1",
      userId: ADMIN_ID,
      clientId: "cli-1",
      clientName: "Claude",
      scope: "mcp",
      resource: null,
    },
    backend,
    "https://travelos.test",
  );

  // 1. tools/list
  const listRes = await callMcpJsonRpc(executor, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {},
  });
  const tools = (listRes.result as { tools: Array<{ name: string }> }).tools;
  const toolNames = new Set(tools.map((t) => t.name));
  assert.ok(toolNames.has("get_app_guide"));
  assert.ok(toolNames.has("get_current_user"));
  assert.ok(toolNames.has("get_workspace_snapshot"));
  assert.ok(toolNames.has("create_task"));
  assert.ok(toolNames.has("create_journey"));
  assert.ok(toolNames.has("create_transaction"));
  assert.ok(toolNames.has("create_doc"));
  assert.ok(toolNames.has("manage_share_link"));
  assert.ok(tools.length >= 25);

  // 1b. resources/list & resources/read expose travelos://guide
  const resList = await callMcpJsonRpc(executor, {
    jsonrpc: "2.0",
    id: 10,
    method: "resources/list",
    params: {},
  });
  const resources = (resList.result as { resources: Array<{ uri: string }> })
    .resources;
  assert.ok(resources.some((r) => r.uri === "travelos://guide"));

  const resRead = await callMcpJsonRpc(executor, {
    jsonrpc: "2.0",
    id: 11,
    method: "resources/read",
    params: { uri: "travelos://guide" },
  });
  const guideText = (
    resRead.result as { contents: Array<{ text: string }> }
  ).contents[0].text;
  assert.match(guideText, /Travel OS \(Egimu Travel\)/);
  assert.match(guideText, /void_transaction/);

  // 2. Admin creates personal task for Budi by name
  const createRes = await callMcpJsonRpc(executor, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "create_task",
      arguments: {
        title: "Follow up visa pelanggan",
        context: "internal",
        assignee: "Budi Sales",
        due: "2026-12-31",
      },
    },
  });
  const createResult = createRes.result as {
    isError?: boolean;
    content: Array<{ text: string }>;
  };
  assert.notEqual(createResult.isError, true);
  assert.equal(recordedCommands.length, 1);
  assert.equal(recordedCommands[0].action, "create_task");
  assert.equal(recordedCommands[0].data?.assignee, MEMBER_ID);
  assert.equal(recordedCommands[0].data?.context, "internal");

  // 3. Admin CANNOT update/status/cancel Budi's personal task via MCP
  for (const [toolName, args] of [
    [
      "update_task",
      {
        id: OTHER_TASK_ID,
        version: 1,
        title: "Hacked",
        assignee: "Budi Sales",
      },
    ],
    [
      "update_task_status",
      { id: OTHER_TASK_ID, version: 1, status: "Done" },
    ],
    ["cancel_task", { id: OTHER_TASK_ID, version: 1 }],
  ] as const) {
    const blockedRes = await callMcpJsonRpc(executor, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    });
    const blockedResult = blockedRes.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    assert.equal(blockedResult.isError, true);
    assert.match(blockedResult.content[0].text, /tidak dapat diedit/);
  }

  // 4. Admin CAN update status of their OWN personal task
  const ownRes = await callMcpJsonRpc(executor, {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "update_task_status",
      arguments: { id: OWN_TASK_ID, version: 1, status: "Done" },
    },
  });
  const ownResult = ownRes.result as { isError?: boolean };
  assert.notEqual(ownResult.isError, true);
  assert.equal(recordedCommands.length, 2);
  assert.equal(recordedCommands[1].action, "task_status");
  assert.equal(recordedCommands[1].id, OWN_TASK_ID);
});
