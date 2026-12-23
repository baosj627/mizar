import { hvigor } from '@ohos/hvigor';
import { appTasks, OhosPluginId, OhosAppContext } from '@ohos/hvigor-ohos-plugin';

// Source roots are additive in Hvigor. Bind the sole entry node to an owned
// projection instead, prepared before its module/dependency graph is evaluated.
const { prepareRegisteredHarmonyModule } = require('./hvigor/mizar-modules.cjs') as {
  prepareRegisteredHarmonyModule(): unknown;
};
prepareRegisteredHarmonyModule();

const { configureHarmonyWorkspaceIdentity } = require('./hvigor/mizar-native-identity.cjs') as {
  configureHarmonyWorkspaceIdentity(context: OhosAppContext, hostDirectory: string): unknown;
};

// The same public hook runs for root CLI and direct DevEco builds. Identity is
// sourced from the workspace, while local certificates and signatures stay put.
hvigor.getRootNode().afterNodeEvaluate(node => {
  const context = node.getContext(OhosPluginId.OHOS_APP_PLUGIN) as OhosAppContext;
  configureHarmonyWorkspaceIdentity(context, context.getProjectPath());
});
export default { system: appTasks, plugins: [] };
