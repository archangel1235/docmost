import { Node } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    communityTemplateVariable: { insertTemplateVariable: () => ReturnType };
  }
}

export const EditableTemplateVariable = Node.create({
  name: "templateVariable",
  inline: true,
  group: "inline",
  atom: true,
  selectable: false,
  addAttributes() {
    return { name: { default: "" } };
  },
  parseHTML() {
    return [];
  },
  renderHTML() {
    return ["span", { "data-template-variable": this.name }];
  },
  addCommands() {
    return { insertTemplateVariable: () => () => false };
  },
});
