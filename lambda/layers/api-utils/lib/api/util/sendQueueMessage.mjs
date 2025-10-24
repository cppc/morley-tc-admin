import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs"

export const sendQueueMessage = async (QueueUrl, MessageAttributes, MessageBody) => {
    try {
        const client = new SQSClient({});
        const input = {
            MessageAttributes,
            MessageBody,
            QueueUrl
        };
        const response = await client.send(new SendMessageCommand(input));
        return response.MessageId;
    } catch (e) {
        console.error(`Error sending queue message: ${e.message}: ${e.stack} on ${QueueUrl}`);
        return null;
    }
};
