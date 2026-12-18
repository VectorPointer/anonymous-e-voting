export interface RegistrationAccessTokenPayload
{
    purpose: 'election-registration';
    portalElectionId: string;
    userId: string;
}

export interface CaCensusUploadTokenPayload
{
    purpose: 'ca-census-upload';
    portalElectionId: string;
    userId: string;
    email: string;
}
