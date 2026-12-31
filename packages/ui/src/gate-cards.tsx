import { useState } from "react";
import { Linking, Pressable, Text, TextInput, View } from "react-native";
import type { PendingGate, ThreadId } from "@chat/core/types";
import { createId as nextId } from "@chat/core/primitives";
import { gateCardsStyles as styles } from "./gate-cards.styles.ts";
import { useChatStore, useStoreSelector } from "./store-hooks.tsx";
import { useTheme } from "./theme-context.tsx";

function ElicitationCard({
  threadId,
  gate,
}: {
  readonly threadId: ThreadId;
  readonly gate: Extract<PendingGate, { kind: "elicitation" }>;
}) {
  const store = useChatStore();
  const { tokens } = useTheme();
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const properties =
    gate.schema !== null &&
    typeof gate.schema["properties"] === "object" &&
    gate.schema["properties"] !== null
      ? (gate.schema["properties"] as Record<string, { title?: string; type?: string }>)
      : {};
  const fieldKeys = Object.keys(properties);

  const resolveElicitation = (action: "accept" | "decline" | "cancel") => {
    if (submitting) return;
    setSubmitting(true);
    store.dispatch({
      type: "GATE_RESOLVE",
      threadId,
      gateId: gate.id,
      resolution: {
        kind: "elicitation",
        action,
        ...(action === "accept" ? { content: formValues } : {}),
      },
      nextIds: {
        userNodeId: nextId("u"),
        assistantNodeId: nextId("a"),
        runId: nextId("r"),
      },
      now: Date.now(),
    });
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.bgElevated,
          borderColor: tokens.colors.accent,
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <Text style={[styles.eyebrow, { color: tokens.colors.accent }]}>INPUT REQUIRED</Text>
      <Text style={[styles.title, { color: tokens.colors.textPrimary }]}>{gate.message}</Text>

      {gate.mode === "url" && gate.url !== null ? (
        <Pressable
          onPress={() => {
            if (gate.url !== null) {
              void Linking.openURL(gate.url).catch(() => {});
            }
          }}
        >
          <Text style={[styles.link, { color: tokens.colors.accent }]}>{gate.url}</Text>
        </Pressable>
      ) : null}

      {gate.mode === "form" && fieldKeys.length > 0 ? (
        <View style={styles.formFields}>
          {fieldKeys.map((key) => {
            const prop = properties[key];
            return (
              <View key={key} style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: tokens.colors.textSecondary }]}>
                  {prop?.title ?? key}
                </Text>
                <TextInput
                  value={formValues[key] ?? ""}
                  onChangeText={(text) =>
                    setFormValues((prev) => ({
                      ...prev,
                      [key]: text,
                    }))
                  }
                  placeholder={key}
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    {
                      color: tokens.colors.textPrimary,
                      backgroundColor: tokens.colors.bgApp,
                      borderColor: tokens.colors.borderStrong,
                    },
                  ]}
                />
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          disabled={submitting}
          onPress={() => resolveElicitation("decline")}
          style={({ pressed }) => [
            styles.btn,
            { borderColor: tokens.colors.borderStrong, opacity: pressed || submitting ? 0.65 : 1 },
          ]}
        >
          <Text style={[styles.btnText, { color: tokens.colors.textSecondary }]}>Decline</Text>
        </Pressable>
        <Pressable
          disabled={submitting}
          onPress={() => resolveElicitation("accept")}
          style={({ pressed }) => [
            styles.btn,
            { backgroundColor: tokens.colors.accent, opacity: pressed || submitting ? 0.72 : 1 },
          ]}
        >
          <Text style={[styles.btnText, { color: tokens.colors.accentFg }]}>Submit</Text>
        </Pressable>
      </View>
    </View>
  );
}

function PermissionCard({
  threadId,
  gate,
}: {
  readonly threadId: ThreadId;
  readonly gate: Extract<PendingGate, { kind: "permission" }>;
}) {
  const store = useChatStore();
  const { tokens } = useTheme();
  const [submitting, setSubmitting] = useState(false);

  const selectOption = (optionId: string) => {
    if (submitting) return;
    setSubmitting(true);
    store.dispatch({
      type: "GATE_RESOLVE",
      threadId,
      gateId: gate.id,
      resolution: { kind: "permission", outcome: "selected", optionId },
      nextIds: {
        userNodeId: nextId("u"),
        assistantNodeId: nextId("a"),
        runId: nextId("r"),
      },
      now: Date.now(),
    });
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.colors.bgElevated,
          borderColor: tokens.colors.warning,
          borderRadius: tokens.radius.md,
        },
      ]}
    >
      <Text style={[styles.eyebrow, { color: tokens.colors.warning }]}>
        {gate.background ? "BACKGROUND PERMISSION" : "PERMISSION REQUIRED"}
      </Text>
      <Text style={[styles.title, { color: tokens.colors.textPrimary }]}>{gate.title}</Text>
      {gate.description.length > 0 ? (
        <Text style={[styles.description, { color: tokens.colors.textSecondary }]}>
          {gate.description}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {gate.options.map((opt) => {
          const isAllow = opt.kind === "allow_once" || opt.kind === "allow_always";
          return (
            <Pressable
              key={opt.id}
              disabled={submitting}
              onPress={() => selectOption(opt.id)}
              style={({ pressed }) => [
                styles.btn,
                isAllow
                  ? { backgroundColor: tokens.colors.accent }
                  : { borderColor: tokens.colors.borderStrong },
                { opacity: pressed || submitting ? 0.7 : 1 },
              ]}
            >
              <Text
                style={[
                  styles.btnText,
                  { color: isAllow ? tokens.colors.accentFg : tokens.colors.textSecondary },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function GateCards({ threadId }: { readonly threadId: ThreadId }) {
  const gateOrder = useStoreSelector((s) => s.threads[threadId]?.pendingGateOrder);
  const gates = useStoreSelector((s) => s.threads[threadId]?.pendingGates);

  if (gateOrder === undefined || gates === undefined || gateOrder.length === 0) {
    return null;
  }

  return (
    <View style={styles.stack}>
      {gateOrder.map((gateId) => {
        const gate = gates[gateId];
        if (gate === undefined) return null;
        switch (gate.kind) {
          case "permission":
            return <PermissionCard key={gateId} threadId={threadId} gate={gate} />;
          case "elicitation":
            return <ElicitationCard key={gateId} threadId={threadId} gate={gate} />;
          default: {
            gate satisfies never;
            return null;
          }
        }
      })}
    </View>
  );
}
