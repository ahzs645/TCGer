import { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  nativeTransport,
  normalizeServer,
  serverLibrary,
  signIn,
  signUp,
  connectAppleLibrary,
  type LibraryService,
} from "@tcg/client-runtime";
import { demoLibrary } from "@tcg/client-runtime/local";
import { Workspace } from "@tcg/client-ui";
import {
  Brand,
  Button,
  color,
  Field,
  message,
  styles as s,
} from "@tcg/client-ui/ui";
import {
  previousLibrary,
  deviceLibrary,
  exportFile,
  importFile,
  pickPhoto,
} from "./device";

import { apple, useSecurity } from "./security";
import { mobileMedia, androidScanner } from "./media";
interface Connection {
  scope?: string;
  demo?: boolean;
  source: string;
  service: LibraryService;
  disconnect?: () => Promise<void>;
}

function Connect({
  open,
  locked,
}: {
  locked: boolean;
  open: (connection: Connection) => void;
}) {
  const [address, setAddress] = useState(
    process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
  );
  const [username, setUsername] = useState("");
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function connect(local = false) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      if (local) {
        const ios = apple && (await connectAppleLibrary(apple, locked));
        if (controller.signal.aborted) return void ios?.close();
        open({
          source: "On this device",
          service: ios?.service ?? {
            ...deviceLibrary,
            scanner: androidScanner,
          },
          disconnect: ios?.close,
        });
        return;
      }
      const baseUrl = normalizeServer(address, __DEV__);
      const token = register
        ? await signUp(baseUrl, username, email, password, controller.signal)
        : await signIn(baseUrl, username, password, controller.signal);
      if (controller.signal.aborted) return;
      const transport = nativeTransport(baseUrl, token);
      const service = serverLibrary(transport, token);
      const ios =
        apple &&
        (await connectAppleLibrary(apple, locked, { baseUrl, token, service }));
      if (controller.signal.aborted) {
        transport.close();
        return void ios?.close();
      }
      open({
        scope: baseUrl,
        source: username.trim() + " · " + new URL(baseUrl).host,
        service: ios?.service ?? { ...service, scanner: androidScanner },
        disconnect: async () => {
          transport.close();
          await ios?.close();
        },
      });
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={[s.body, { maxWidth: 520, paddingTop: 36 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Brand />
      <Text accessibilityRole="header" style={s.title}>
        Open a collection
      </Text>
      <View style={s.panel}>
        <Text style={s.heading}>On this device</Text>
        <Text style={s.meta}>
          Start a local collection or merge a portable backup in Settings. Local
          changes stay on this device.
        </Text>
        {Platform.OS === "ios" && !apple && (
          <Text style={s.meta}>
            The iOS tools are unavailable in this build. This library uses the
            preview SQLite database. Install the native preview to use the Swift
            library.
          </Text>
        )}
        <Button
          title="Open local library"
          disabled={busy}
          onPress={() => void connect(true)}
        />
        <Button
          title="Try demo"
          quiet
          disabled={busy}
          onPress={() =>
            open({
              demo: true,
              source: "Temporary demo",
              service: demoLibrary(),
            })
          }
        />
      </View>
      <View style={s.panel}>
        <Text style={s.heading}>Connect to a server</Text>
        <Field
          label="API address"
          value={address}
          editable={!busy}
          placeholder="https://your-server.example/api"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setAddress}
        />
        <Field
          label="Username"
          value={username}
          editable={!busy}
          autoCapitalize="none"
          autoComplete="username"
          autoCorrect={false}
          onChangeText={setUsername}
        />
        {register && (
          <Field
            label="Email"
            value={email}
            editable={!busy}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setEmail}
          />
        )}
        <Field
          label="Password"
          value={password}
          editable={!busy}
          secureTextEntry
          autoComplete={register ? "new-password" : "current-password"}
          onChangeText={setPassword}
        />
        <Text style={s.meta}>
          Use a trusted TCGer server. Sign-in lasts until you disconnect or
          close the app.
        </Text>
        {!!error && (
          <Text accessibilityRole="alert" style={{ color: color.danger }}>
            {error}
          </Text>
        )}
        <Button
          title={busy ? "Connecting…" : register ? "Create account" : "Sign in"}
          disabled={
            busy ||
            (register && (!email.trim() || password.length < 8)) ||
            !address.trim() ||
            !username.trim() ||
            !password
          }
          onPress={() => void connect()}
        />
        <Button
          quiet
          disabled={busy}
          title={register ? "Back to sign in" : "Register on this server"}
          onPress={() => {
            setRegister(!register);
            setPassword("");
            setError("");
          }}
        />
      </View>
    </ScrollView>
  );
}

export default function App() {
  const [active, set] = useState<Connection>();
  const security = useSecurity();
  const [closing, close] = useState(false);
  async function disconnect() {
    close(true);
    security.consume();
    set(undefined);
    try {
      await active?.disconnect?.();
    } finally {
      close(false);
    }
  }
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={s.root}>
        <KeyboardAvoidingView
          style={s.root}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View
            style={security.shield || closing ? { display: "none" } : s.root}
            accessibilityElementsHidden={security.shield}
            importantForAccessibility={
              security.shield ? "no-hide-descendants" : "auto"
            }
          >
            {active ? (
              <Workspace
                active={security.foreground && !security.shield && !closing}
                io={mobileMedia}
                scope={active.scope}
                demo={active.demo}
                source={active.source}
                service={active.service}
                pick={pickPhoto}
                previousLibrary={
                  active.service.apple && !active.service.remote
                    ? previousLibrary
                    : undefined
                }
                importFile={importFile}
                exportFile={exportFile}
                exitLabel={
                  active.service.remote ? "Disconnect" : "Close library"
                }
                exit={() => void disconnect()}
                accountClosed={
                  active.service.remote ? () => void disconnect() : undefined
                }
                security={{
                  enabled: security.enabled === true,
                  toggle: security.toggle,
                }}
                link={security.shield ? undefined : security.link}
                consumeLink={security.consume}
              />
            ) : (
              <Connect open={set} locked={security.enabled === true} />
            )}
          </View>
          {security.shield && (
            <View style={s.body}>
              <Brand />
              <Text style={s.title}>
                {security.enabled === undefined
                  ? "Checking device security"
                  : "TCGer is locked"}
              </Text>
              {!!security.error && (
                <Text accessibilityRole="alert" style={{ color: color.danger }}>
                  {security.error}
                </Text>
              )}
              {(security.enabled !== undefined || !!security.error) && (
                <Button
                  title={security.enabled === undefined ? "Retry" : "Unlock"}
                  disabled={security.pending}
                  onPress={() => void security.unlock()}
                />
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
