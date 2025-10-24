import {SendEmailCommand, SESClient} from "@aws-sdk/client-ses";

const createSendEmailCommand = (toAddress, fromAddress, subject, body) => {
  return new SendEmailCommand({
    Destination: {
      ToAddresses: [
        toAddress,
      ],
    },
    Message: {
      Body: {
        Text: {
          Charset: "UTF-8",
          Data: body,
        },
      },
      Subject: {
        Charset: "UTF-8",
        Data: subject,
      },
    },
    Source: fromAddress,
  });
};

export const sendIt = async (sender, recipient, subject, body) => {
  const sendEmailCommand = createSendEmailCommand(
    recipient,
    sender,
    subject,
    body
  );

  try {
    return await (new SESClient({})).send(sendEmailCommand);
  } catch (caught) {
    if (caught instanceof Error && caught.name === "MessageRejected") {
      return caught;
    }
    throw caught;
  }
};
