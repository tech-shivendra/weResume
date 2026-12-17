import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop, Text as SvgText } from "react-native-svg";
import { weResumeColors } from "../theme/tokens";

/**
 * Vector hub illustration derived directly from Figma node `8:78` ("Connected apps illustration").
 */
export function IntegrationsHubIllustration() {
  return (
    <View style={styles.container}>
      <Svg width={326} height={150} viewBox="0 0 326 150" fill="none">
        <Defs>
          <RadialGradient id="weResumeOrb" cx="50%" cy="35%" r="60%">
            <Stop offset="0%" stopColor="#ffcfc4" />
            <Stop offset="55%" stopColor="#e96858" />
            <Stop offset="100%" stopColor="#c74e40" />
          </RadialGradient>
        </Defs>

        {/* Connection curves */}
        <Path d="M66 30 C108 30, 114 66, 146 72" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />
        <Path d="M40 75 C88 75, 108 75, 140 75" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />
        <Path d="M78 122 C112 122, 118 86, 146 80" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />
        <Path d="M254 30 C216 30, 210 66, 180 72" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />
        <Path d="M286 76 C236 76, 216 76, 186 76" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />
        <Path d="M244 122 C210 122, 204 86, 180 80" stroke="#C5ADBC" strokeWidth={1.4} strokeLinecap="round" />

        {/* Central glowing orb */}
        <Circle cx={163} cy={75} r={34} fill="url(#weResumeOrb)" opacity={0.22} />
        <Circle cx={163} cy={75} r={25} fill="url(#weResumeOrb)" />

        {/* 6 surrounding capability tiles matching Figma 8:93 .. 8:130 */}
        <Rect x={45} y={11} width={40} height={38} rx={11} fill={weResumeColors.surface} stroke={weResumeColors.border} />
        <SvgText x={65} y={34} textAnchor="middle" fill={weResumeColors.textPrimary} fontSize={12} fontWeight="700">
          {"</>"}
        </SvgText>

        <Rect x={16} y={56} width={40} height={38} rx={11} fill="#4d415a" />
        <SvgText x={36} y={79} textAnchor="middle" fill="#ffffff" fontSize={12} fontWeight="700">
          {">_"}
        </SvgText>

        <Rect x={57} y={103} width={40} height={38} rx={11} fill="#f1ecf5" stroke="#ded5c9" />
        <SvgText x={77} y={126} textAnchor="middle" fill="#573b55" fontSize={11} fontWeight="700">
          {"{ }"}
        </SvgText>

        <Rect x={232} y={11} width={40} height={38} rx={11} fill="#f9e8e2" stroke="#e9c8be" />
        <SvgText x={252} y={34} textAnchor="middle" fill="#b45145" fontSize={11} fontWeight="700">
          {"APP"}
        </SvgText>

        <Rect x={268} y={58} width={40} height={38} rx={11} fill={weResumeColors.surface} stroke={weResumeColors.border} />
        <SvgText x={288} y={81} textAnchor="middle" fill="#7c5651" fontSize={11} fontWeight="700">
          {"NET"}
        </SvgText>

        <Rect x={224} y={103} width={40} height={38} rx={11} fill="#f1ecf5" stroke="#ded5c9" />
        <SvgText x={244} y={126} textAnchor="middle" fill="#573b55" fontSize={11} fontWeight="700">
          {"API"}
        </SvgText>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    height: 150,
  },
});
