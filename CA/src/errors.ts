export const INVALID_ELECTION_CREDENTIALS_ERROR =
    'Invalid user or code for this election';

export const USER_ALREADY_REGISTERED_COMMITMENT_ERROR =
    'This user already registered a commitment for this election. Commitments cannot be changed.';

export const DUPLICATE_ELECTION_COMMITMENT_ERROR =
    'This commitment is already registered for the election';

export function buildUsedUserRemovalError(userId: string): string
{
    return `Cannot remove user "${userId}" from the census because it already registered a commitment.`;
}

export function buildUsedUserCodeChangeError(userId: string): string
{
    return `Cannot change the code for user "${userId}" because it already registered a commitment.`;
}

export function isCensusConflictError(message: string): boolean
{
    return message.startsWith('Cannot remove user "') || message.startsWith('Cannot change the code for user "');
}

export function isUserAlreadyRegisteredCommitmentError(message: string): boolean
{
    return message === USER_ALREADY_REGISTERED_COMMITMENT_ERROR;
}

export function isDuplicateCommitmentError(message: string): boolean
{
    return message === DUPLICATE_ELECTION_COMMITMENT_ERROR;
}
