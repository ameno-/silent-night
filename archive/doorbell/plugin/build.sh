#!/bin/bash
# tsc + openclaw plugins build, then restore the config schema that the generator drops for feature plugins.
set -e; cd "$(dirname "$0")/silent-night"
npx tsc -p tsconfig.json && npx openclaw plugins build
python3 - <<'PY'
import json
m=json.load(open('openclaw.plugin.json'))
m['configSchema']['properties']={'holdHostCalls':{'type':'boolean','description':'Hold host-side network tools for approval in sandboxed sessions. Off by default.'},'boundaryFile':{'type':'string','description':'Standing-allowance boundary policy file, outside any agent workspace.'},'grantMinutes':{'type':'integer','minimum':1,'maximum':60},'roomName':{'type':'string','description':'Name of the sealed room sandbox. Default tax-room.'},'roomIncognito':{'type':'boolean','description':'Use an incognito room session. Off by default until OpenClaw fixes incognito tool continuation.'},'roomUiPort':{'type':'integer','minimum':1024,'maximum':65535,'description':'Port of the room own Control UI. Default 18790.'},'doorPort':{'type':'integer','minimum':1024,'maximum':65535,'description':'Host loopback port the room door listens on. Default 19002.'},'roomDir':{'type':'string','description':'Directory holding the room scripts.'},'roomDocs':{'type':'string','description':'Folder mounted read-only as /sandbox/docs.'},'roomPack':{'type':'string','description':'Folder mounted read-only as /sandbox/pack.'},'roomCalc':{'type':'string','description':'Folder mounted read-only as /sandbox/calc.'},'roomSkills':{'type':'string','description':'Colon-separated skill folders for the room workspace.'}}
json.dump(m,open('openclaw.plugin.json','w'),indent=2); open('openclaw.plugin.json','a').write('\n')
PY
