#!/usr/bin/env node
// The command an MCP client starts. It works from any folder, and with every Node 22, because tsx is found beside this file.
import { register } from "tsx/esm/api";

register();
const { serve } = await import("../src/mcp.ts");
serve();
