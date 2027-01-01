import cf from "./icons/Arch_Amazon-CloudFront_48.svg";
import waf from "./icons/Arch_AWS-WAF_48.svg";
import s3 from "./icons/Arch_Amazon-Simple-Storage-Service_48.svg";
import gateway from "./icons/Arch_Amazon-API-Gateway_48.svg";
import ec2 from "./icons/Arch_Amazon-EC2_48.svg";
import rds from "./icons/Arch_Amazon-RDS_48.svg";
import lambdaIconUrl from "./icons/Arch_AWS-Lambda_48.svg";
import appSyncIconUrl from "./icons/Arch_AWS-AppSync_48.svg";
import dynamoDbIconUrl from "./icons/Arch_Amazon-DynamoDB_48.svg";
import snsTopicIconUrl from "./icons/Arch_Amazon-Simple-Notification-Service_48.svg";
import sqsQueueIconUrl from "./icons/Arch_Amazon-Simple-Queue-Service_48.svg";

const SERVICE_ICON_URL = {
  cf,
  waf,
  s3,
  gateway,
  ec2,
  rds,
  lambda: lambdaIconUrl,
  appSync: appSyncIconUrl,
  dynamoDbTable: dynamoDbIconUrl,
  sqsQueue: sqsQueueIconUrl,
  snsTopic: snsTopicIconUrl,
};

// 隣にサービス名の文字があるので alt は空。draggable を切らないと、絵の上から始めたドラッグが画像の持ち出しになる
export const ServiceGlyph = ({
  kind,
  sizePx,
}: {
  kind: keyof typeof SERVICE_ICON_URL;
  sizePx: number;
}) => (
  <img
    className="service-glyph"
    src={SERVICE_ICON_URL[kind]}
    width={sizePx}
    height={sizePx}
    alt=""
    draggable={false}
  />
);
