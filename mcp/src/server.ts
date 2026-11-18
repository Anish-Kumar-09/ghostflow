import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { DATA_REPOS_DIR, MAX_SIMULATION_WEEKS } from '@reality-twin/ingest';
import { calibrateTool, compareTool, listRepos, simulateTool } from './tools.ts';

const overrides = z.record(z.string(), z.number()).describe('Scenario_Constant values: AGSHR, PRCAP, REVIEWERS, TESTGATE');
const weeks = z.number().int().min(1).max(MAX_SIMULATION_WEEKS).optional().describe('Weeks to run, 1 to 38 (default 13)');
const repo = z.string().regex(/^[^/\s]+\/[^/\s]+$/).describe('Repository as owner/name');

function asResult(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

function asError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

/**
 * The stdio server of requirement 6.1, with the four tools. `dir` is the `data/repos/` directory the tools read.
 * Tool handlers never write files, and none of them makes a network request.
 */
export function createServer(dir: string = DATA_REPOS_DIR): McpServer {
  const server = new McpServer({ name: 'reality-twin', version: '0.0.0' });

  server.registerTool(
    'list_repos',
    { description: 'List the preloaded repository Snapshots and whether each has a Calibration_File.', inputSchema: {} },
    () => asResult(listRepos(dir)),
  );

  server.registerTool(
    'simulate',
    {
      description: 'Run the calibrated baseline and a scenario at weeks 4, 8 and 13, with the holdout verdict and errors. Every number carries its Run_ID and variable.',
      inputSchema: { repo, overrides: overrides.optional(), weeks },
    },
    (args) => {
      try {
        return asResult(simulateTool(args, dir));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.registerTool(
    'calibrate',
    {
      description: 'Re-run the calibration of an existing Snapshot without network access. Writes no file.',
      inputSchema: { repo, trainWeeks: z.number().int().min(4).max(39).optional() },
    },
    (args) => {
      try {
        return asResult(calibrateTool(args, dir));
      } catch (error) {
        return asError(error);
      }
    },
  );

  server.registerTool(
    'compare',
    {
      description: 'Compare two scenarios of one repository at weeks 4, 8 and 13: the delta of each output, with both Run_IDs.',
      inputSchema: { repo, a: overrides, b: overrides, weeks },
    },
    (args) => {
      try {
        return asResult(compareTool(args, dir));
      } catch (error) {
        return asError(error);
      }
    },
  );

  return server;
}

/** `node mcp/src/server.ts`: serve the tools over stdio. Nothing else may write to stdout. */
export async function main(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
