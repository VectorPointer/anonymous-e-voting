export declare const internalRoutes: {
  readonly v1: {
    readonly electionConfig:          (portalElectionId: string) => string
    readonly electionState:           (portalElectionId: string) => string
    readonly importDeployedContracts: (portalElectionId: string) => string
    readonly importDkgArtifact:       (portalElectionId: string) => string
    readonly importTallyResult:       (portalElectionId: string) => string
    readonly relayerChainDrain:       (chainRef: string) => string
    readonly relayerChainDisable:     (chainRef: string) => string
    readonly relayerChainEnable:      (chainRef: string) => string
  }
}
