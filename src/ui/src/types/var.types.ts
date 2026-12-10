export type VarsContextType = {
    cal: Record<string, unknown>;
    car: Record<string, unknown>;
    mail: Record<string, unknown>;
    setVar: (group: "cal" | "car" | "mail", key: string, value: unknown) => void;
    getVar: (group: "cal" | "car" | "mail", key: string) => unknown;
    resetVars: (group: "cal" | "car" | "mail") => void;
};