// Filled in for this family's copy.
//  sealed: the app's Google ID, locked with the family passcode (tools/seal.js); opened after the passcode is entered.
//  clientId / clientSecret: the app's Google ID in plain text instead (when there is no passcode) (a "TVs and Limited Input devices" OAuth client in the Pocket Trips
//    Google Cloud project). For an installed app like this Google treats the "secret" as not really secret.
//  allowedAccounts: SHA-256 (hex) of each Google account email sync will accept, lower case, so no address is
//    readable here. Make one with: node tools/account.js "name@gmail.com". Empty = any.
//  passcode: { salt, hash } of the family passcode (PBKDF2-SHA-256, 300000 rounds, hex). Empty = no passcode.
//    Make one with: node tools/passcode.js "the passcode"
window.TRIPS_CONFIG = { clientId: "", clientSecret: "", sealed: "Jor2AaiJNXbO1oOOnFmCkUm/uPga5YKsg5k477UaiWTvDRRUSTqvuR6tCyQNXC1uYKDSHFPcc2H7D2SMBevGD4ZujK9iOUVzLLHFrJerMLwg4Jz6jlDGr2J71kvAeIZI5ycA5jSAzURMDZsH2clduZT/Lfcn48cqfhLFKeKMWboZSAvsfwLsK+tMfDfo6rbPLHKp2TEepkK3QuYTIxpQ8B0MAKB5rJaQ", allowedAccounts: ["da51cbc797c1c6ea01eca7ca9b0f091428837ad0ab6c619450c5255bacb70355"], passcode: { salt: "fb63da0e845c21d095d7af43aa4d12f5", hash: "892db861894b8b4a744d812847c050bca29e7f26b50b4025daeec385576521c2" } };
