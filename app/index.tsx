import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, baseUrl, dollars, Profile, RequestItem, setApiToken } from "../lib/api";
import { clearToken, readToken, saveToken } from "../lib/session";

const green = "#164f43";
type Tab = "overview" | "requests" | "account";
type StatusFilter = "all" | "submitted" | "approved" | "rejected";

const statusStyle: Record<string, { backgroundColor: string; color: string }> = {
  submitted: { backgroundColor: "#fff1d8", color: "#8b5b08" },
  approved: { backgroundColor: "#e3f2e9", color: "#176447" },
  rejected: { backgroundColor: "#fde9e6", color: "#a33d34" },
};

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [items, setItems] = useState<RequestItem[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [showPassword, setShowPassword] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [itemName, setItemName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("");
  const [decisionNotes, setDecisionNotes] = useState<Record<number, string>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [tab, setTab] = useState<Tab>("overview");
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [openAudits, setOpenAudits] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    void (async () => {
      const stored = await readToken();
      if (stored) {
        setApiToken(stored);
        setToken(stored);
      } else {
        setInitialLoading(false);
      }
    })();
  }, []);

  const load = useCallback(async () => {
    try {
      const [me, response] = await Promise.all([
        api<Profile>("/me"),
        api<{ data: RequestItem[] }>("/requests"),
      ]);
      setProfile(me);
      setItems(response.data);
      setError("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  async function signIn() {
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError("");
    setAuthMessage("");
    try {
      const result = await api<{ token: string }>("/tokens", {
        method: "POST",
        body: JSON.stringify({ email: email.trim().toLowerCase(), password, device_name: "Forge mobile" }),
      });
      setApiToken(result.token);
      await saveToken(result.token);
      setToken(result.token);
      setPassword("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signUp() {
    if (name.trim().length < 2 || !email.trim() || !password || !confirmPassword) {
      setError("Enter your name, email, and both password fields.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Those passwords don’t match.");
      return;
    }
    setBusy(true);
    setError("");
    setAuthMessage("");
    try {
      const result = await api<{ message: string; email: string }>("/register", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          password_confirmation: confirmPassword,
        }),
      });
      setAuthMessage(`${result.message} We sent a verification link to ${result.email}.`);
      setAuthMode("signin");
      setPassword("");
      setConfirmPassword("");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    Alert.alert("Sign out?", "You can sign back in at any time.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => {
          void (async () => {
            try {
              await api("/tokens/current", { method: "DELETE" });
            } catch {
              // Clear the local credential even when the server is offline.
            }
            await clearToken();
            setApiToken(null);
            setToken(null);
            setProfile(null);
            setItems([]);
            setTab("overview");
            setInitialLoading(false);
          })();
        },
      },
    ]);
  }

  async function submitRequest() {
    const cents = Math.round(Number(unitCost) * 100);
    const count = Number(quantity);
    if (itemName.trim().length < 3 || !Number.isInteger(count) || count < 1 || !Number.isFinite(cents) || cents < 1) {
      setError("Add an item name, whole-number quantity, and valid unit cost.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/requests", {
        method: "POST",
        body: JSON.stringify({ item_name: itemName.trim(), quantity: count, unit_cost_cents: cents }),
      });
      setItemName("");
      setQuantity("1");
      setUnitCost("");
      setShowRequestForm(false);
      setNotice("Request submitted for review.");
      setTab("requests");
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function confirmDecision(item: RequestItem, decision: "approved" | "rejected") {
    const title = decision === "approved" ? "Approve this request?" : "Reject this request?";
    const action = decision === "approved" ? "Approve" : "Reject";
    Alert.alert(title, `${item.item_name} · ${dollars(item.total_cents)}`, [
      { text: "Cancel", style: "cancel" },
      {
        text: action,
        style: decision === "rejected" ? "destructive" : "default",
        onPress: () => void decide(item, decision),
      },
    ]);
  }

  async function decide(item: RequestItem, decision: "approved" | "rejected") {
    setBusy(true);
    setError("");
    try {
      await api(`/requests/${item.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, decision_note: decisionNotes[item.id]?.trim() || null }),
      });
      setDecisionNotes((current) => ({ ...current, [item.id]: "" }));
      setNotice(`Request ${decision}.`);
      await load();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const isApprover = profile?.role === "approver";
  const counts = useMemo(() => ({
    all: items.length,
    submitted: items.filter((item) => item.status === "submitted").length,
    approved: items.filter((item) => item.status === "approved").length,
    rejected: items.filter((item) => item.status === "rejected").length,
  }), [items]);
  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesStatus = filter === "all" || item.status === filter;
    const searchable = `${item.item_name} ${item.requester?.name ?? ""} ${item.decision_note ?? ""}`.toLowerCase();
    return matchesStatus && searchable.includes(query.trim().toLowerCase());
  }), [items, filter, query]);
  const requestedTotal = items.reduce((sum, item) => sum + item.total_cents, 0);

  if (!token) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.login}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.loginContent}>
            <Brand />
            <Text style={styles.kicker}>PURCHASE CONTROL</Text>
            <Text style={styles.heroTitle}>Decisions, wherever work takes you.</Text>
            <Text style={styles.subtitle}>Review purchase requests, submit items, and keep the full audit trail close at hand.</Text>
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>{authMode === "signin" ? "Sign in to your workspace" : "Create your requester account"}</Text>
              <View style={styles.authTabs}>
                <AuthTab label="Sign in" active={authMode === "signin"} onPress={() => { setAuthMode("signin"); setError(""); }} />
                <AuthTab label="Create account" active={authMode === "signup"} onPress={() => { setAuthMode("signup"); setError(""); }} />
              </View>
              {authMode === "signup" ? <Field label="Your name">
                <TextInput style={styles.input} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" textContentType="name" placeholder="Full name" placeholderTextColor={colors.muted} autoCorrect={false} />
              </Field> : null}
              <Field label="Email address">
                <TextInput style={styles.input} value={email} onChangeText={(value) => setEmail(value.replace(/\s/g, ""))} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" importantForAutofill="yes" placeholder="name@example.com" placeholderTextColor={colors.muted} selectionColor={green} underlineColorAndroid="transparent" />
              </Field>
              <Field label="Password">
                <View style={styles.passwordRow}>
                  <TextInput style={[styles.input, styles.passwordInput]} value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete={authMode === "signin" ? "current-password" : "new-password"} textContentType={authMode === "signin" ? "password" : "newPassword"} placeholder={authMode === "signin" ? "Your password" : "At least 12 characters"} placeholderTextColor={colors.muted} selectionColor={green} underlineColorAndroid="transparent" />
                  <Pressable onPress={() => setShowPassword((value) => !value)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} hitSlop={10} style={styles.showButton}><Text style={styles.showText}>{showPassword ? "Hide" : "Show"}</Text></Pressable>
                </View>
              </Field>
              {authMode === "signup" ? <>
                <Text style={styles.passwordHelp}>Use 12+ characters with uppercase, lowercase, a number, and a symbol.</Text>
                <Field label="Confirm password"><TextInput style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" placeholder="Enter your password again" placeholderTextColor={colors.muted} selectionColor={green} underlineColorAndroid="transparent" /></Field>
              </> : null}
              <Pressable onPress={authMode === "signin" ? signIn : signUp} disabled={busy} style={({ pressed }) => [styles.primary, pressed && styles.pressed, busy && styles.disabled]}>
                {busy ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>{authMode === "signin" ? "Sign in  →" : "Create account  →"}</Text>}
              </Pressable>
              {authMessage ? <Text style={styles.success}>{authMessage}</Text> : null}
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Text style={styles.small}>{authMode === "signin" ? "Use your verified Forge account. New here? Create an account above." : "Public accounts have requester access. Approver access is assigned by an administrator."}</Text>
            </View>
            <Text style={styles.hint}>API address: {baseUrl()}</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  if (initialLoading && !profile) {
    return <SafeAreaView style={styles.safe} edges={["top", "bottom"]}><View style={styles.loading}><ActivityIndicator size="large" color={green} /><Text style={styles.small}>Opening your Forge workspace…</Text></View></SafeAreaView>;
  }

  if (error && !profile) {
    return <SafeAreaView style={styles.safe} edges={["top", "bottom"]}><View style={styles.loading}><View style={styles.emptyIcon}><Text style={styles.emptyIconText}>!</Text></View><Text style={styles.pageTitle}>We couldn’t open your workspace</Text><Text style={styles.subtitle}>{error}</Text><Pressable onPress={() => { setInitialLoading(true); void load(); }} style={styles.primary}><Text style={styles.primaryText}>Try again</Text></Pressable><Pressable onPress={() => void signOut()} style={styles.textButton}><Text style={styles.link}>Sign out</Text></Pressable></View></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.appShell}>
        <View style={styles.topBar}>
          <Brand compact />
          <Pressable onPress={() => setTab("account")} accessibilityRole="button" accessibilityLabel="Open account" style={styles.avatar}><Text style={styles.avatarText}>{profile?.name?.slice(0, 1).toUpperCase() || "F"}</Text></Pressable>
        </View>
        {notice ? <Pressable onPress={() => setNotice("")} style={styles.notice}><Text style={styles.noticeText}>✓  {notice}</Text><Text style={styles.noticeDismiss}>×</Text></Pressable> : null}
        {error ? <Pressable onPress={() => setError("")} style={styles.errorBanner}><Text style={styles.errorBannerText}>{error}</Text><Text style={styles.noticeDismiss}>×</Text></Pressable> : null}
        {tab === "overview" ? <Overview
          profile={profile}
          isApprover={Boolean(isApprover)}
          counts={counts}
          requestedTotal={requestedTotal}
          items={(isApprover ? items.filter((item) => item.status === "submitted") : items).slice(0, 3)}
          refreshing={refreshing}
          onRefresh={refresh}
          onGoRequests={() => setTab("requests")}
          onNewRequest={() => { setShowRequestForm(true); setTab("requests"); }}
          renderCard={(item) => <RequestCard key={item.id} item={item} isApprover={Boolean(isApprover)} busy={busy} note={decisionNotes[item.id] || ""} setNote={(value) => setDecisionNotes((current) => ({ ...current, [item.id]: value }))} auditOpen={openAudits.includes(item.id)} toggleAudit={() => setOpenAudits((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])} decide={confirmDecision} />}
        /> : null}
        {tab === "requests" ? <RequestsScreen
          items={visibleItems}
          totalCount={items.length}
          filter={filter}
          setFilter={setFilter}
          query={query}
          setQuery={setQuery}
          isApprover={Boolean(isApprover)}
          busy={busy}
          refreshing={refreshing}
          showRequestForm={showRequestForm}
          setShowRequestForm={setShowRequestForm}
          itemName={itemName}
          setItemName={setItemName}
          quantity={quantity}
          setQuantity={setQuantity}
          unitCost={unitCost}
          setUnitCost={setUnitCost}
          onSubmit={submitRequest}
          onRefresh={refresh}
          notes={decisionNotes}
          setNote={(id, value) => setDecisionNotes((current) => ({ ...current, [id]: value }))}
          openAudits={openAudits}
          toggleAudit={(id) => setOpenAudits((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])}
          decide={confirmDecision}
        /> : null}
        {tab === "account" ? <AccountScreen profile={profile} onSignOut={signOut} /> : null}
        <View style={styles.bottomNav}>
          <NavButton label="Overview" icon="⌂" active={tab === "overview"} onPress={() => setTab("overview")} />
          <NavButton label={isApprover ? "Review" : "Requests"} icon="▤" active={tab === "requests"} onPress={() => setTab("requests")} badge={isApprover ? counts.submitted : undefined} />
          <NavButton label="Account" icon="◉" active={tab === "account"} onPress={() => setTab("account")} />
        </View>
      </View>
    </SafeAreaView>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return <View style={[styles.brand, compact && styles.brandCompact]}><Text style={styles.logo}>F</Text><Text style={[styles.brandText, compact && styles.brandCompactText]}>Forge</Text>{!compact ? <Text style={styles.brandSub}>APPROVALS · MOBILE</Text> : null}</View>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text>{children}</View>;
}

function AuthTab({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.authTab, active && styles.authTabActive]}><Text style={[styles.authTabText, active && styles.authTabTextActive]}>{label}</Text></Pressable>;
}

function Overview({ profile, isApprover, counts, requestedTotal, items, refreshing, onRefresh, onGoRequests, onNewRequest, renderCard }: {
  profile: Profile | null;
  isApprover: boolean;
  counts: Record<StatusFilter, number>;
  requestedTotal: number;
  items: RequestItem[];
  refreshing: boolean;
  onRefresh: () => void;
  onGoRequests: () => void;
  onNewRequest: () => void;
  renderCard: (item: RequestItem) => React.ReactNode;
}) {
  return <ScrollView contentContainerStyle={styles.screen} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={green} />}>
    <Text style={styles.kicker}>{isApprover ? "PURCHASE CONTROL · REVIEW" : "YOUR PURCHASE WORKSPACE"}</Text>
    <Text style={styles.pageTitle}>{isApprover ? "Review desk" : `Good ${greeting()}, ${profile?.name?.split(" ")[0] || "there"}.`}</Text>
    <Text style={styles.subtitle}>{isApprover ? "A clear view of every request waiting for a decision." : "Your requests and decisions, all in one place."}</Text>
    <View style={styles.metricsRow}>
      <Metric label="Awaiting" value={counts.submitted} tint="gold" />
      <Metric label="Approved" value={counts.approved} tint="green" />
      <Metric label="Requests" value={counts.all} tint="ink" />
    </View>
    <View style={styles.totalCard}><View><Text style={styles.cardEyebrow}>TOTAL REQUESTED</Text><Text style={styles.totalValue}>{dollars(requestedTotal)}</Text></View><Text style={styles.totalIcon}>↗</Text></View>
    {!isApprover ? <Pressable onPress={onNewRequest} style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}><View style={styles.actionIcon}><Text style={styles.actionIconText}>＋</Text></View><View style={styles.actionCopy}><Text style={styles.actionTitle}>Start a purchase request</Text><Text style={styles.small}>Add an item and send it for approval.</Text></View><Text style={styles.actionArrow}>›</Text></Pressable> : <View style={styles.infoBanner}><Text style={styles.infoDot}>●</Text><Text style={styles.small}>Every decision is saved with the approver and added to the audit trail.</Text></View>}
    <View style={styles.sectionHeading}><View><Text style={styles.cardEyebrow}>{isApprover ? "INCOMING" : "LATEST ACTIVITY"}</Text><Text style={styles.sectionTitle}>{isApprover ? "Needs your review" : "Recent requests"}</Text></View><Pressable onPress={onGoRequests}><Text style={styles.link}>See all →</Text></Pressable></View>
    {items.length ? items.map(renderCard) : <EmptyState title={isApprover ? "All caught up" : "Your list starts here"} body={isApprover ? "New purchases waiting for review will show here." : "Create a purchase request to track its status and review history."} />}
  </ScrollView>;
}

function RequestsScreen(props: {
  items: RequestItem[]; totalCount: number; filter: StatusFilter; setFilter: (filter: StatusFilter) => void; query: string; setQuery: (query: string) => void;
  isApprover: boolean; busy: boolean; refreshing: boolean; showRequestForm: boolean; setShowRequestForm: (open: boolean) => void;
  itemName: string; setItemName: (value: string) => void; quantity: string; setQuantity: (value: string) => void; unitCost: string; setUnitCost: (value: string) => void;
  onSubmit: () => void; onRefresh: () => void; notes: Record<number, string>; setNote: (id: number, value: string) => void; openAudits: number[]; toggleAudit: (id: number) => void;
  decide: (item: RequestItem, decision: "approved" | "rejected") => void;
}) {
  const filters: { key: StatusFilter; label: string }[] = [
    { key: "all", label: "All" }, { key: "submitted", label: "Awaiting" }, { key: "approved", label: "Approved" }, { key: "rejected", label: "Rejected" },
  ];
  return <FlatList
    data={props.items}
    keyExtractor={(item) => String(item.id)}
    refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} tintColor={green} />}
    contentContainerStyle={styles.requestsContent}
    ListHeaderComponent={<>
      <Text style={styles.kicker}>{props.isApprover ? "INCOMING PURCHASES" : "YOUR PURCHASES"}</Text>
      <Text style={styles.pageTitle}>{props.isApprover ? "Request queue" : "Requests"}</Text>
      <Text style={styles.subtitle}>{props.totalCount} {props.totalCount === 1 ? "request" : "requests"} · pull down to refresh</Text>
      {!props.isApprover ? <Pressable onPress={() => props.setShowRequestForm(!props.showRequestForm)} style={styles.outlineAction}><Text style={styles.outlineActionText}>{props.showRequestForm ? "×  Close form" : "＋  New request"}</Text></Pressable> : null}
      {!props.isApprover && props.showRequestForm ? <View style={styles.panel}><Text style={styles.panelTitle}>New purchase request</Text><Text style={styles.small}>Requests enter the review queue immediately.</Text><Field label="Item or service"><TextInput style={styles.input} value={props.itemName} onChangeText={props.setItemName} placeholder="e.g. Team laptop" placeholderTextColor={colors.muted} maxLength={120} /></Field><View style={styles.formRow}><View style={styles.formHalf}><Field label="Quantity"><TextInput style={styles.input} value={props.quantity} onChangeText={props.setQuantity} keyboardType="number-pad" placeholder="1" placeholderTextColor={colors.muted} /></Field></View><View style={styles.formHalf}><Field label="Unit cost (USD)"><TextInput style={styles.input} value={props.unitCost} onChangeText={props.setUnitCost} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={colors.muted} /></Field></View></View><Pressable onPress={props.onSubmit} disabled={props.busy} style={[styles.primary, props.busy && styles.disabled]}>{props.busy ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Submit for review →</Text>}</Pressable></View> : null}
      <View style={styles.searchWrap}><Text style={styles.searchIcon}>⌕</Text><TextInput value={props.query} onChangeText={props.setQuery} placeholder="Search item, requester, note" placeholderTextColor={colors.muted} style={styles.searchInput} returnKeyType="search" /><Pressable onPress={() => props.setQuery("")} accessibilityLabel="Clear search"><Text style={styles.clearSearch}>×</Text></Pressable></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>{filters.map((option) => <Pressable key={option.key} onPress={() => props.setFilter(option.key)} style={[styles.filterChip, props.filter === option.key && styles.filterChipActive]}><Text style={[styles.filterText, props.filter === option.key && styles.filterTextActive]}>{option.label}</Text></Pressable>)}</ScrollView>
    </>}
    renderItem={({ item }) => <RequestCard item={item} isApprover={props.isApprover} busy={props.busy} note={props.notes[item.id] || ""} setNote={(value) => props.setNote(item.id, value)} auditOpen={props.openAudits.includes(item.id)} toggleAudit={() => props.toggleAudit(item.id)} decide={props.decide} />}
    ListEmptyComponent={<EmptyState title={props.query || props.filter !== "all" ? "No matching requests" : "Nothing in the queue yet"} body={props.query || props.filter !== "all" ? "Try another search or status filter." : "Requests and their audit history will appear here."} />}
    ListFooterComponent={<Text style={styles.footer}>Every decision leaves an audit trail.</Text>}
  />;
}

function RequestCard({ item, isApprover, busy, note, setNote, auditOpen, toggleAudit, decide }: {
  item: RequestItem; isApprover: boolean; busy: boolean; note: string; setNote: (value: string) => void; auditOpen: boolean; toggleAudit: () => void;
  decide: (item: RequestItem, decision: "approved" | "rejected") => void;
}) {
  const visual = statusStyle[item.status] || statusStyle.submitted;
  return <View style={styles.requestCard}>
    <View style={styles.cardTop}><View style={[styles.statusBadge, { backgroundColor: visual.backgroundColor }]}><Text style={[styles.statusText, { color: visual.color }]}>{item.status.toUpperCase()}</Text></View><Text style={styles.total}>{dollars(item.total_cents)}</Text></View>
    <Text style={styles.requestName}>{item.item_name}</Text>
    <Text style={styles.small}>{item.quantity} × {dollars(item.unit_cost_cents)}{item.requester ? ` · Requested by ${item.requester.name}` : ""}</Text>
    <Text style={styles.dateText}>Submitted {new Date(item.created_at).toLocaleDateString()}</Text>
    {item.decision_note ? <View style={styles.noteBox}><Text style={styles.noteLabel}>DECISION NOTE</Text><Text style={styles.noteText}>{item.decision_note}</Text></View> : null}
    {isApprover && item.status === "submitted" ? <View style={styles.decisionArea}><Text style={styles.fieldLabel}>Decision note <Text style={styles.optional}>(optional)</Text></Text><TextInput style={styles.noteInput} value={note} onChangeText={setNote} placeholder="Add context for your decision" placeholderTextColor={colors.muted} multiline maxLength={1000} /><View style={styles.formRow}><Pressable disabled={busy} onPress={() => decide(item, "approved")} style={[styles.approveButton, busy && styles.disabled]}><Text style={styles.approveText}>✓  Approve</Text></Pressable><Pressable disabled={busy} onPress={() => decide(item, "rejected")} style={[styles.rejectButton, busy && styles.disabled]}><Text style={styles.rejectText}>Reject</Text></Pressable></View></View> : null}
    <Pressable onPress={toggleAudit} style={styles.auditToggle}><Text style={styles.auditToggleText}>{auditOpen ? "⌄" : "›"}  {item.events?.length || 0} audit {item.events?.length === 1 ? "event" : "events"}</Text><Text style={styles.auditId}>REQUEST #{item.id}</Text></Pressable>
    {auditOpen ? <View style={styles.auditList}>{item.events?.length ? item.events.map((event, index) => <View style={styles.auditEvent} key={`${item.id}-${index}`}><View style={styles.timelineDot} /><View style={styles.auditCopy}><Text style={styles.auditAction}>{event.action}</Text><Text style={styles.small}>{new Date(event.created_at).toLocaleString()}</Text>{event.note ? <Text style={styles.noteText}>{event.note}</Text> : null}</View></View>) : <Text style={styles.small}>No events recorded yet.</Text>}</View> : null}
  </View>;
}

function AccountScreen({ profile, onSignOut }: { profile: Profile | null; onSignOut: () => void }) {
  return <ScrollView contentContainerStyle={styles.screen}>
    <Text style={styles.kicker}>YOUR WORKSPACE</Text>
    <Text style={styles.pageTitle}>Account</Text>
    <View style={styles.profileCard}><View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{profile?.name?.slice(0, 1).toUpperCase() || "F"}</Text></View><Text style={styles.profileName}>{profile?.name}</Text><Text style={styles.profileEmail}>{profile?.email}</Text><View style={styles.rolePill}><Text style={styles.roleText}>{profile?.role === "approver" ? "APPROVER" : "REQUESTER"}</Text></View></View>
    <View style={styles.settingsGroup}><Text style={styles.cardEyebrow}>SECURITY & PRIVACY</Text><InfoRow title="Private sign-in" detail="Your API token is stored securely on this device." icon="⌑"/><InfoRow title="Auditable decisions" detail="Approvals and rejections are saved with the acting account." icon="✓"/><InfoRow title="Role access" detail="Your role controls which purchase actions are available." icon="◈"/></View>
    <Pressable onPress={onSignOut} style={styles.signOutButton}><Text style={styles.signOutText}>Sign out</Text></Pressable>
    <Text style={styles.footer}>Forge Approvals · Mobile</Text>
  </ScrollView>;
}

function InfoRow({ title, detail, icon }: { title: string; detail: string; icon: string }) {
  return <View style={styles.infoRow}><View style={styles.infoIcon}><Text style={styles.infoIconText}>{icon}</Text></View><View style={styles.infoCopy}><Text style={styles.infoTitle}>{title}</Text><Text style={styles.small}>{detail}</Text></View></View>;
}

function Metric({ label, value, tint }: { label: string; value: number; tint: "gold" | "green" | "ink" }) {
  return <View style={[styles.metric, tint === "gold" && styles.metricGold, tint === "green" && styles.metricGreen]}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

function NavButton({ label, icon, active, onPress, badge }: { label: string; icon: string; active: boolean; onPress: () => void; badge?: number }) {
  return <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} style={styles.navButton}><View style={[styles.navIconWrap, active && styles.navIconWrapActive]}><Text style={[styles.navIcon, active && styles.navIconActive]}>{icon}</Text>{badge ? <View style={styles.navBadge}><Text style={styles.navBadgeText}>{badge > 9 ? "9+" : badge}</Text></View> : null}</View><Text style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text></Pressable>;
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <View style={styles.emptyState}><View style={styles.emptyIcon}><Text style={styles.emptyIconText}>✓</Text></View><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.small}>{body}</Text></View>;
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

const colors = { ink: "#172b28", muted: "#89948f", body: "#66736d", line: "#e6e4dc", paper: "#f5f3ec", white: "#ffffff" };
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  appShell: { flex: 1, backgroundColor: colors.paper },
  login: { flex: 1, paddingHorizontal: 24, maxWidth: 560, width: "100%", alignSelf: "center" },
  loginContent: { flexGrow: 1, justifyContent: "center", paddingVertical: 24 },
  brand: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 32 },
  brandCompact: { marginBottom: 0, gap: 8 },
  logo: { backgroundColor: green, color: "#f5e8c7", overflow: "hidden", borderRadius: 12, width: 40, height: 40, textAlign: "center", textAlignVertical: "center", fontFamily: "Georgia", fontSize: 24, fontStyle: "italic" },
  brandText: { fontFamily: "Georgia", fontSize: 24, color: green },
  brandCompactText: { fontSize: 20 },
  brandSub: { fontSize: 9, letterSpacing: 1.4, color: "#73837b" },
  kicker: { fontSize: 10, fontWeight: "800", letterSpacing: 1.7, color: green, marginVertical: 9 },
  heroTitle: { fontFamily: "Georgia", fontSize: 36, lineHeight: 43, color: colors.ink, marginVertical: 8 },
  pageTitle: { fontFamily: "Georgia", fontSize: 31, lineHeight: 38, color: colors.ink, marginTop: 2 },
  subtitle: { fontSize: 14, lineHeight: 21, color: colors.body, marginTop: 5, marginBottom: 14 },
  panel: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 18, padding: 19, marginVertical: 10 },
  panelTitle: { fontSize: 17, fontWeight: "700", color: colors.ink, marginBottom: 8 },
  authTabs: { flexDirection: "row", backgroundColor: "#f1f0ea", padding: 4, borderRadius: 10, marginVertical: 8 },
  authTab: { flex: 1, padding: 10, alignItems: "center", borderRadius: 8 },
  authTabActive: { backgroundColor: colors.white, elevation: 1 },
  authTabText: { fontSize: 12, color: colors.body, fontWeight: "600" },
  authTabTextActive: { color: green },
  field: { marginTop: 9 },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: "#43564e", marginBottom: 2 },
  input: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 12, fontSize: 15, color: colors.ink, marginVertical: 5, flex: 1, opacity: 1 },
  passwordRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.line, borderRadius: 10, marginVertical: 5, paddingRight: 10, backgroundColor: colors.white },
  passwordInput: { borderWidth: 0, marginVertical: 0 },
  showButton: { padding: 8 },
  showText: { fontSize: 12, color: green, fontWeight: "700" },
  passwordHelp: { fontSize: 10, lineHeight: 15, color: colors.body, marginTop: 3 },
  primary: { backgroundColor: green, padding: 14, minHeight: 48, borderRadius: 10, alignItems: "center", justifyContent: "center", marginTop: 10 },
  primaryText: { color: colors.white, fontWeight: "800", fontSize: 14 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.58 },
  small: { fontSize: 12, lineHeight: 18, color: colors.body, marginTop: 6 },
  error: { backgroundColor: "#fff0ed", color: "#9e382c", padding: 11, borderRadius: 9, marginVertical: 9, lineHeight: 18 },
  success: { backgroundColor: "#e8f4ed", color: green, padding: 11, borderRadius: 9, marginVertical: 9, lineHeight: 18 },
  hint: { fontSize: 10, color: colors.muted, textAlign: "center", marginTop: 10 },
  topBar: { height: 58, backgroundColor: "#fffefa", borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#e4eee8", alignItems: "center", justifyContent: "center" },
  avatarText: { color: green, fontWeight: "800", fontSize: 15 },
  screen: { paddingHorizontal: 18, paddingTop: 17, paddingBottom: 24, maxWidth: 760, width: "100%", alignSelf: "center" },
  metricsRow: { flexDirection: "row", gap: 9, marginTop: 8, marginBottom: 11 },
  metric: { flex: 1, minHeight: 76, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 12, justifyContent: "center" },
  metricGold: { backgroundColor: "#fff9ed", borderColor: "#f0dfbd" },
  metricGreen: { backgroundColor: "#edf5ef", borderColor: "#d8e9dc" },
  metricValue: { color: colors.ink, fontFamily: "Georgia", fontSize: 24 },
  metricLabel: { color: colors.body, fontSize: 10, fontWeight: "700", marginTop: 3 },
  totalCard: { backgroundColor: green, borderRadius: 16, minHeight: 91, paddingHorizontal: 17, paddingVertical: 15, flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  cardEyebrow: { fontSize: 9, fontWeight: "800", letterSpacing: 1.4, color: "#718078" },
  totalValue: { color: colors.white, fontFamily: "Georgia", fontSize: 27, marginTop: 5 },
  totalIcon: { color: "#d9e9df", fontSize: 30 },
  actionCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", marginVertical: 8 },
  actionIcon: { width: 39, height: 39, borderRadius: 12, backgroundColor: "#e6f1ea", alignItems: "center", justifyContent: "center" },
  actionIconText: { color: green, fontSize: 24, lineHeight: 27 },
  actionCopy: { flex: 1, marginLeft: 11 },
  actionTitle: { fontSize: 13, fontWeight: "800", color: colors.ink },
  actionArrow: { color: green, fontSize: 25, paddingHorizontal: 4 },
  infoBanner: { flexDirection: "row", gap: 9, alignItems: "center", backgroundColor: "#fff5e4", borderRadius: 12, padding: 13, marginVertical: 8 },
  infoDot: { color: "#c28b2e", fontSize: 10 },
  sectionHeading: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 20, marginBottom: 6 },
  sectionTitle: { fontSize: 18, fontWeight: "800", color: colors.ink, marginTop: 4 },
  link: { color: green, fontSize: 12, fontWeight: "800" },
  bottomNav: { minHeight: 65, paddingTop: 8, paddingBottom: 4, backgroundColor: "#fffefa", borderTopWidth: 1, borderTopColor: colors.line, flexDirection: "row", justifyContent: "space-around", alignItems: "center" },
  navButton: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
  navIconWrap: { width: 43, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 14, position: "relative" },
  navIconWrapActive: { backgroundColor: "#e6f1ea" },
  navIcon: { color: "#75817b", fontSize: 20, lineHeight: 23 },
  navIconActive: { color: green },
  navLabel: { fontSize: 10, color: "#78837e", fontWeight: "600" },
  navLabelActive: { color: green, fontWeight: "800" },
  navBadge: { position: "absolute", right: 0, top: -3, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: "#b34438", alignItems: "center", justifyContent: "center" },
  navBadgeText: { color: colors.white, fontSize: 8, fontWeight: "800" },
  requestsContent: { paddingHorizontal: 18, paddingTop: 17, paddingBottom: 22, maxWidth: 760, width: "100%", alignSelf: "center", flexGrow: 1 },
  outlineAction: { borderWidth: 1, borderColor: green, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 14, alignSelf: "flex-start", marginVertical: 4 },
  outlineActionText: { color: green, fontWeight: "800", fontSize: 12 },
  formRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  formHalf: { flex: 1, minWidth: 0 },
  searchWrap: { flexDirection: "row", alignItems: "center", backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, marginTop: 10 },
  searchIcon: { color: green, fontSize: 22, marginRight: 6 },
  searchInput: { flex: 1, paddingVertical: 12, color: colors.ink, fontSize: 13 },
  clearSearch: { fontSize: 21, color: colors.muted, paddingHorizontal: 4 },
  filterRow: { gap: 7, paddingVertical: 11 },
  filterChip: { paddingVertical: 8, paddingHorizontal: 13, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 20 },
  filterChipActive: { backgroundColor: green, borderColor: green },
  filterText: { fontSize: 11, color: colors.body, fontWeight: "700" },
  filterTextActive: { color: colors.white },
  requestCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, padding: 15, marginVertical: 7 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  statusBadge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  statusText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.6 },
  total: { fontWeight: "900", fontSize: 16, color: colors.ink },
  requestName: { fontSize: 17, color: colors.ink, fontWeight: "800", marginBottom: 3 },
  dateText: { fontSize: 10, color: "#75817b", marginTop: 7 },
  noteBox: { backgroundColor: "#f6f6f1", borderRadius: 10, padding: 11, marginTop: 10 },
  noteLabel: { color: "#74817a", fontSize: 9, letterSpacing: 1, fontWeight: "800", marginBottom: 4 },
  noteText: { fontSize: 12, color: "#344841", lineHeight: 18, marginTop: 4 },
  decisionArea: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 12, paddingTop: 10 },
  optional: { color: colors.muted, fontWeight: "400" },
  noteInput: { minHeight: 55, textAlignVertical: "top", backgroundColor: "#fbfbf8", borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 11, color: colors.ink, fontSize: 12 },
  approveButton: { flex: 1, alignItems: "center", paddingVertical: 12, borderRadius: 9, backgroundColor: green, marginTop: 8 },
  approveText: { color: colors.white, fontSize: 12, fontWeight: "800" },
  rejectButton: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 9, borderWidth: 1, borderColor: "#c7877e", marginTop: 8 },
  rejectText: { color: "#963e34", fontSize: 12, fontWeight: "800" },
  auditToggle: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 12, paddingTop: 11, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  auditToggleText: { color: green, fontSize: 11, fontWeight: "800" },
  auditId: { fontSize: 9, color: "#87928c", letterSpacing: 0.7 },
  auditList: { paddingTop: 12, paddingLeft: 3 },
  auditEvent: { flexDirection: "row", gap: 10, paddingBottom: 13 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#79a18c", marginTop: 4 },
  auditCopy: { flex: 1 },
  auditAction: { fontSize: 11, color: colors.ink, fontWeight: "800" },
  emptyState: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 30, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, marginVertical: 8 },
  emptyIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#e7f1eb", alignItems: "center", justifyContent: "center", marginBottom: 10 },
  emptyIconText: { color: green, fontWeight: "900", fontSize: 18 },
  emptyTitle: { color: colors.ink, fontWeight: "800", fontSize: 15 },
  footer: { color: colors.muted, fontSize: 10, textAlign: "center", paddingVertical: 18 },
  notice: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 16, marginTop: 10, padding: 11, backgroundColor: "#e8f4ed", borderRadius: 10 },
  noticeText: { color: green, fontSize: 12, fontWeight: "700", flex: 1 },
  noticeDismiss: { color: green, fontSize: 18, paddingHorizontal: 4 },
  errorBanner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: 16, marginTop: 10, padding: 11, backgroundColor: "#fff0ed", borderRadius: 10 },
  errorBannerText: { color: "#9e382c", fontSize: 12, flex: 1, lineHeight: 17 },
  profileCard: { alignItems: "center", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 23, marginTop: 12 },
  profileAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: green, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  profileAvatarText: { color: "#f5e8c7", fontSize: 25, fontFamily: "Georgia" },
  profileName: { color: colors.ink, fontSize: 19, fontWeight: "800" },
  profileEmail: { color: colors.body, fontSize: 12, marginTop: 5 },
  rolePill: { backgroundColor: "#e6f1ea", borderRadius: 14, paddingVertical: 6, paddingHorizontal: 11, marginTop: 13 },
  roleText: { color: green, fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  settingsGroup: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, paddingHorizontal: 14, paddingTop: 15, marginTop: 14 },
  infoRow: { flexDirection: "row", gap: 11, paddingVertical: 13, borderTopWidth: 1, borderTopColor: "#efeee8", marginTop: 9 },
  infoIcon: { width: 30, height: 30, borderRadius: 10, backgroundColor: "#e8f1eb", alignItems: "center", justifyContent: "center" },
  infoIconText: { color: green, fontWeight: "900" },
  infoCopy: { flex: 1 },
  infoTitle: { color: colors.ink, fontSize: 12, fontWeight: "800" },
  signOutButton: { alignItems: "center", padding: 14, borderWidth: 1, borderColor: "#c7877e", borderRadius: 10, marginTop: 18 },
  signOutText: { color: "#963e34", fontWeight: "800", fontSize: 13 },
  textButton: { padding: 12 },
  loading: { flex: 1, padding: 26, alignItems: "center", justifyContent: "center" },
});
