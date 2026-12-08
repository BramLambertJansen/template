// At startup: the registry or a call of integrations.client is not right (spec koppelingsregister, Startup). The
// message names the name of the integration and the rule.
export class IntegrationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IntegrationConfigError';
  }
}
