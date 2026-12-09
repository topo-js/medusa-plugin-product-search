import type { MedusaContainer } from "@medusajs/framework/types";
import { Modules, ContainerRegistrationKeys } from "@medusajs/framework/utils";
import jwt from "jsonwebtoken";

type Headers = { headers: Record<string, string> };

// An admin user with a signed JWT, for medusaIntegrationTestRunner suites.
export const createAdminHeaders = async (
  container: MedusaContainer,
  email = "admin@test.com",
): Promise<Headers> => {
  const user = await container.resolve(Modules.USER).createUsers({ email });

  const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
    provider_identities: [{ provider: "emailpass", entity_id: email }],
    app_metadata: { user_id: user.id },
  });

  const { jwtSecret } = container.resolve(
    ContainerRegistrationKeys.CONFIG_MODULE,
  ).projectConfig.http;

  const token = jwt.sign(
    {
      actor_id: user.id,
      actor_type: "user",
      auth_identity_id: identity.id,
      app_metadata: { user_id: user.id },
    },
    jwtSecret as string,
  );

  return { headers: { Authorization: `Bearer ${token}` } };
};
