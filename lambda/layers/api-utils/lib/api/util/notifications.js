export class Notification {
  constructor() {
  }

  buildEmailMessage(code) {
    return {
      subject: this.subject(),
      body: `${this.greeting()}\n\n` +
        (this.linkStep()
          ? `Click the link below to ${this.linkStep()}, and when prompted, ` +
          `${code ? "enter your temporary code" : this.nextStep()}.` + "\n\n" +
          `${code ? this.formatResetCodeMessage(code) : ""}`
          : this.message()) + "\n\n"
    }
  }

  subject() {
    return "Notification"
  }

  greeting() {
    return "Hello"
  }

  formatResetCodeMessage(code) {
    return "";
  }

  message() {
    return "";
  }

  linkStep() {
    return false;
  }

  nextStep() {
    return "";
  }

  sendUser(user) {

  }
}

const adminAppUrlBase = process.env.ADMIN_URL;
const patientAppUrlBase = process.env.PATIENT_URL;
const adminAppId = 'admin-fe';
const patientAppId = 'patient-fe';

const appUrlMap = {
  [adminAppId]: adminAppUrlBase,
  [patientAppId]: patientAppUrlBase,
}

export class NotificationType {
  constructor({
                subject = "Notification",
                greeting = "Hello",
                linkStep = "",
                nextStep = "",
                message = "A message from PRIMO"
              }) {
    this.subject = subject;
    this.greeting = greeting;
    this.linkStep = linkStep;
    this.nextStep = nextStep;
    this.message = message;
  }

  formatVerifyLink(code, appId) {
    return `https://${appUrlMap[appId]}/verify-code?codeId=${code.id}`
  }

  formatResetCodeMessage(code, appId) {
    return (
      "Temporary code: " + code.code + "\n" +
      "The passcode will be valid for " +
      code.codeExpirationTime.toString() + " " + code.codeExpirationUnits + "\n\n" +
      (this.linkStep ? this.formatVerifyLink(code, appId) + "\n\n" : "") +
      "Do not share this code with anyone."
    )  }

  buildEmailMessage(code, appId) {
    return {
      subject: this.subject,
      body: `${this.greeting}\n\n` +
        (this.linkStep
          ? `Click the link below to ${this.linkStep}, and when prompted, ` +
          `${code ? "enter your temporary code" : this.nextStep}.` + "\n\n" +
          `${code ? this.formatResetCodeMessage(code, appId) : ""}`
          : this.message) + "\n\n"
    }
  }
}

export class UserNotification extends Notification {
  userId = null;

  constructor(userId) {
    super();
    this.userId = userId;
  }


}
