// Test-Anmeldedienst (OIDC) für lokale Tests ohne Keycloak.
// Jeder Benutzername wird akzeptiert, das Passwort ist egal. E-Mail = <name>@example.com.
// Start: node tests/mock-oidc.mjs   (Port 4000, App unter http://localhost:3000)
import Provider from "oidc-provider";

const port = Number(process.env.MOCK_OIDC_PORT ?? 4000);
const issuer = `http://localhost:${port}`;
const appUrl = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");

const provider = new Provider(issuer, {
  clients: [
    {
      client_id: "makaboard",
      client_secret: "makaboard-test-secret",
      redirect_uris: [`${appUrl}/auth/callback`],
      post_logout_redirect_uris: [`${appUrl}/`],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "client_secret_post",
    },
  ],
  claims: {
    openid: ["sub"],
    email: ["email", "email_verified"],
    profile: ["name", "given_name", "family_name", "preferred_username"],
  },
  features: {
    devInteractions: { enabled: true },
    rpInitiatedLogout: { enabled: true },
  },
  cookies: { keys: ["nur-fuer-tests"] },
  async findAccount(_ctx, id) {
    // „vorname.nachname“ → „Vorname Nachname“ (Produktvideo), sonst „Name Test“
    const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
    const [first, last] = id.includes(".") ? id.split(".", 2).map(cap) : [cap(id), "Test"];
    return {
      accountId: id,
      async claims() {
        // „fake-<name>“: trägt die Adresse von <name> ein, aber unbestätigt (prüft, dass MakaBoard ihr nicht traut)
        const fake = id.startsWith("fake-");
        return {
          sub: `sub-${id}`,
          email: `${fake ? id.slice(5) : id}@example.com`,
          email_verified: !fake,
          name: `${first} ${last}`,
          given_name: first,
          family_name: last,
          preferred_username: id,
        };
      },
    };
  },
});

provider.listen(port, () => {
  console.log(`Test-OIDC läuft auf ${issuer} (Client makaboard / makaboard-test-secret)`);
});
