// Error classes of the outbound client (spec uitgaande-client): ordinary Errors, so INTERNAL_ERROR in a route. A
// message never names a parameter value, query or header.

// At startup: the configuration of createOutboundClient is not right.
export class OutboundConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundConfigError';
  }
}

// A wrong call of client.call; nothing goes out on the network.
export class OutboundUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundUsageError';
  }
}

// A call under the marker (in withUser or afterCommit); nothing goes out on the network.
export class OutboundForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundForbiddenError';
  }
}
