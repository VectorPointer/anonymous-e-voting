export const internalRoutes = {
  v1: {
    electionConfig: (portalElectionId) =>
      `/internal/v1/elections/${encodeURIComponent(portalElectionId)}/config`,

    electionState: (portalElectionId) =>
      `/internal/v1/elections/${encodeURIComponent(portalElectionId)}/state`,

    importDeployedContracts: (portalElectionId) =>
      `/internal/v1/elections/${encodeURIComponent(portalElectionId)}/import-deployed-contracts`,

    importDkgArtifact: (portalElectionId) =>
      `/internal/v1/elections/${encodeURIComponent(portalElectionId)}/import-dkg-artifact`,

    importTallyResult: (portalElectionId) =>
      `/internal/v1/elections/${encodeURIComponent(portalElectionId)}/import-tally-result`,

    relayerChainDrain: (chainRef) =>
      `/internal/v1/relayer/chains/${encodeURIComponent(chainRef)}/drain`,

    relayerChainDisable: (chainRef) =>
      `/internal/v1/relayer/chains/${encodeURIComponent(chainRef)}/disable`,

    relayerChainEnable: (chainRef) =>
      `/internal/v1/relayer/chains/${encodeURIComponent(chainRef)}/enable`,
  },
}
