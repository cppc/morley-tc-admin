import { CognitoJwtVerifier } from "aws-jwt-verify";

// Verifier that expects valid access tokens:
const verifier = CognitoJwtVerifier.create({
    userPoolId: process.env.COGNITO_POOL_ID,
    tokenUse: "id",
    clientId: process.env.COGNITO_CLIENT_ID,
});

const getUserInfo = async event => {
    if (event && event.headers) {
        const auth = event.headers['Authorization'];

        if (auth) {
            const token = event.headers['Authorization'].replace(/^Bearer /, '');
            if (token) {
                try {
                    const payload = await verifier.verify(token);
                    console.log("Token is valid. Payload:", payload);
                    return payload;
                } catch (e) {
                    console.error("Pool Id:", process.env.COGNITO_POOL_ID)
                    console.error('Token error:', e);
                }
            }
        }
    }

    return null;
};

export default getUserInfo;
