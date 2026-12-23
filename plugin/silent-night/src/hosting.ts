// What the room says about where its model runs.
//
// The room's default is a model server on this machine ("local"). A hosted
// deployment sets modelHosting to "hosted": the model runs elsewhere, so the
// room must say the prompts leave this machine while the sandbox itself still
// has no network.
//
// The Control UI, the room receipt and the node tests all read these strings,
// so a wording change cannot drift between the screen and the certificate.

export type ModelHosting = "local" | "hosted";

export function modelHosting(value: unknown): ModelHosting {
  return value === "hosted" ? "hosted" : "local";
}

/**
 * The badge on a model row: "local" means the model server is on this machine,
 * "hosted" means it is not, "gateway" means the Gateway reached it another way.
 */
export function modelBadge(hosting: ModelHosting, localBase: boolean): string {
  if (hosting === "hosted") return "hosted";
  return localBase ? "local" : "gateway";
}

export function modelPickerLabel(hosting: ModelHosting): string {
  return hosting === "hosted" ? "Model · hosted" : "Model · local only";
}

export function openingLabel(hosting: ModelHosting): string {
  return hosting === "hosted"
    ? "opening sandbox · no network · hosted model"
    : "opening sandbox · no network · local model only";
}

/**
 * The room's real rule, stated plainly. The sandbox has no network; the model
 * call is made by the Gateway on this host, so the band names the sandbox,
 * never the whole room, and the hosted-model chip sits beside it.
 */
export function bandTitle(hosting: ModelHosting): string {
  return hosting === "hosted"
    ? "Classified · OpenShell sealed sandbox · no network"
    : "Classified · OpenShell sealed room · no network";
}

export function pickerHint(hosting: ModelHosting, provider: string, model: string): string {
  const ref = provider && model ? `${provider}/${model}` : "";
  return hosting === "hosted"
    ? `The Gateway allows one hosted model for the room agent (${ref}, provider ${provider}). The tools stay in the sealed room with no network; the prompts go to that provider, so they leave this machine.`
    : `The Gateway allows one local model for the room agent (${ref}).`;
}

export function certificateMemoryRow(hosting: ModelHosting): string {
  return hosting === "hosted"
    ? "prompt text sent to the hosted model provider"
    : "prompt text in the model server's memory";
}

export function certificateParagraph(hosting: ModelHosting): string {
  return hosting === "hosted"
    ? "The model provider and the OpenClaw gateway run outside the room. The questions you typed and the documents the agent read were sent to the model provider and left this machine. That copy is not wiped here, and no receipt could promise otherwise."
    : "The local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory. That copy is not wiped here, and no receipt could promise otherwise.";
}

export function receiptLimit(hosting: ModelHosting): string {
  return hosting === "hosted"
    ? "Limit: the room's memory is covered, but the hosted model provider and the OpenClaw gateway run outside the room; the prompt text went to the provider and left this machine."
    : "Limit: the room's memory is covered, but the local model server and the OpenClaw gateway run outside the room and hold prompt text in their own memory.";
}

export function sealedNotice(hosting: ModelHosting, label: string): string {
  return hosting === "hosted" ? `Model: ${label} · hosted.` : `Model: ${label} · local.`;
}
