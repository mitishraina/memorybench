// Copy an existing run into a new run ID starting at a given phase, reusing its
// ingest/search state (no provider calls). Usage:
//   bun run scripts/copy-run.ts <sourceRunId> <newRunId> <fromPhase> [answeringModel] [judgeModel]
import { CheckpointManager } from "../src/orchestrator/checkpoint"
import type { PhaseId } from "../src/types/checkpoint"

const [source, target, fromPhase, answeringModel, judge] = process.argv.slice(2)
if (!source || !target || !fromPhase) {
  console.error("usage: copy-run.ts <sourceRunId> <newRunId> <fromPhase> [answeringModel] [judgeModel]")
  process.exit(1)
}
new CheckpointManager().copyCheckpoint(source, target, fromPhase as PhaseId, {
  ...(answeringModel ? { answeringModel } : {}),
  ...(judge ? { judge } : {}),
})
