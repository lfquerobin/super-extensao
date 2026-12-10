import React from "react";
import {UiDisclosure} from "../../ui";
const ToggleSection: React.FC<{name: string; children: React.ReactNode}> = ({name, children}) => (
  <UiDisclosure title={name}>{children}</UiDisclosure>
);
export default ToggleSection;
