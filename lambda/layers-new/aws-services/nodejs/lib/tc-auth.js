import {GetSecretValueCommand, SecretsManagerClient} from "@aws-sdk/client-secrets-manager";
import FormData from 'form-data';
import axios from 'axios';

let clientId, clientSecret;
let SECRET_ID = process.env.SECRET_ID;
const secretsClient = new SecretsManagerClient({})

const getCredentials = async (id) => {
  if (id) {
    const cmd = new GetSecretValueCommand({
      SecretId: SECRET_ID
    });
    const secretResponse = await secretsClient.send(cmd);
    const creds = JSON.parse(secretResponse.SecretString);
    clientId = creds.clientId;
    clientSecret = creds.clientSecret;
  } else {
    throw new Error('invalid credentials')
  }
}

export const authorizer = async () => {
  if (!clientId || !clientSecret) {
    await getCredentials(SECRET_ID)
  }

  let data = new FormData();
  data.append('client_id', clientId);
  data.append('client_secret', clientSecret);
  data.append('grant_type', 'client_credentials');

  try {
    const config = {
      method: 'post',
      maxBodyLength: Infinity,
      url: 'https://api.secure.thoroughcare.com/oauth/token',
      headers: {
        ...data.getHeaders(),
        // 'Accept': 'application/json',
        // 'Content-Type': 'multipart/form-data'
      },
      data,
    };

    const response = await axios.request(config);

    console.debug("Token:", response);

    // Audit log successful authorization
    await logFhirRequest('POST', '/oauth/token', response.status, {
      grantType: 'client_credentials'
    });

    return response.data;

  } catch (error) {
    console.error('Error:', error);

    // Audit log authorization failure
    await logError(error, {
      operation: 'oauth-token',
      endpoint: '/oauth/token',
      status: error.response?.status || 500
    });

    return {
      statusCode: error.response?.status || 500,
      body: JSON.stringify({
        message: error.message
      })
    };
  }
}
