// gaubee-x 品牌标记：来自应用自己的图标（深色圆角砖 + 「g」白字），
// 替代 Solid Glass 的默认 GlassMark（vendor 的 logo 不属于本应用）。
import { Image } from "nsh";

import mark from "../../assets/brand/mark.png";

export function BrandMark(props: { size?: number; testID?: string }) {
  const size = props.size ?? 24;
  return (
    <Image
      src={mark}
      testID={props.testID}
      accessible={false}
      style={{ width: size, height: size, objectFit: "contain" }}
    />
  );
}
