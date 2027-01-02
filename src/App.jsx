import React, { useState, useEffect } from "react";
import { supabase } from "./supabaseClient.js";
import { LoginScreen } from "./components/LoginScreen.jsx";
import { Layout } from "./components/Layout.jsx";
import { MyRoleContext } from "./contexts.js";
import { Dashboard } from "./components/Dashboard.jsx";
import { VenuesScreen } from "./components/VenuesScreen.jsx";
import { DrinksScreen } from "./components/DrinksScreen.jsx";
import { BreweriesScreen, BrandsScreen } from "./components/BreweriesAndBrandsScreens.jsx";
import { ShopsScreen } from "./components/ShopsScreen.jsx";
import { EventsScreen } from "./components/EventsScreen.jsx";
import { FlashScreen } from "./components/FlashScreen.jsx";
import { ComingSoon } from "./components/ComingSoon.jsx";
import { MarketingScreen } from "./components/MarketingScreen.jsx";
import { HomeTilesScreen } from "./components/HomeTilesScreen.jsx";
import { PlayGamesScreen } from "./components/PlayGamesScreen.jsx";
import { DataBaseOverviewScreen } from "./components/DataBaseOverviewScreen.jsx";
import { CollaboratorsScreen } from "./components/CollaboratorsScreen.jsx";
import { UsersScreen } from "./components/UsersScreen.jsx";
import { ReportsScreen } from "./components/ReportsScreen.jsx";
import { NotificationsScreen } from "./components/NotificationsScreen.jsx";
import { ChatTeamScreen, ChatUsersScreen, ChatBusinessScreen } from "./components/ChatScreen.jsx";
import { AuditLogScreen } from "./components/AuditLogScreen.jsx";
import { ClaimsScreen } from "./components/ClaimsScreen.jsx";
import { BusinessAccountsScreen } from "./components/BusinessAccountsScreen.jsx";
import { BusinessAccountDetailScreen } from "./components/BusinessAccountDetailScreen.jsx";
import { MyBusinessEntitiesScreen } from "./components/MyBusinessEntitiesScreen.jsx";
import { SettingsScreen } from "./components/SettingsScreen.jsx";
import { IntegrationsScreen } from "./components/IntegrationsScreen.jsx";
import { CountryRulesScreen } from "./components/CountryRulesScreen.jsx";
import { OfficialStoriesScreen } from "./components/OfficialStoriesScreen.jsx";
import { FeatureFlagsScreen } from "./components/FeatureFlagsScreen.jsx";
import { MeetSettingsScreen } from "./components/MeetSettingsScreen.jsx";
import { CrashReportsScreen } from "./components/CrashReportsScreen.jsx";
import { AnalyticsScreen } from "./components/AnalyticsScreen.jsx";
import { MyActivityScreen } from "./components/MyActivityScreen.jsx";

const SUPABASE_PROJECT_URL = "https://supabase.com/dashboard/project/rkmmrzkqzqpntgiguajz";

export default function App() {
  // authChecked distingue "en cours de vérification" de "vérifié, pas connecté" — évite un
  // flash de l'écran de connexion pendant la vérification initiale de session.
  const [authChecked, setAuthChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [myRole, setMyRole] = useState(null);
  const [myFirstName, setMyFirstName] = useState("");
  const [myLastName, setMyLastName] = useState("");
  const [myAvatarUrl, setMyAvatarUrl] = useState(null);
  const [chatTeamTargetId, setChatTeamTargetId] = useState(null);
  const [myCanModerate, setMyCanModerate] = useState(false);
  const [myUserId, setMyUserId] = useState(null);
  const [screen, setScreen] = useState("dashboard");
  const [viewedClaimEntity, setViewedClaimEntity] = useState(null); // {type, id} | null
  const [viewedBusinessAccountId, setViewedBusinessAccountId] = useState(null);
  const [viewedUserId, setViewedUserId] = useState(null);
  const [viewedAdminId, setViewedAdminId] = useState(null);

  // Vérifie une session déjà active (ex. après un rafraîchissement de page) — revérifie le
  // rôle à chaque fois, pas seulement à la connexion, au cas où il aurait changé depuis.
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setAuthChecked(true);
        return;
      }
      const { data: profile } = await supabase.from("profiles").select("role, active, blocked_until, can_moderate, name, last_name, avatar_url").eq("id", data.session.user.id).single();
      const stillBlocked = profile && profile.active === false && (!profile.blocked_until || new Date(profile.blocked_until) > new Date());
      if (profile && ["editor", "super_editor", "moderator", "business", "admin", "super_admin"].includes(profile.role) && !stillBlocked) {
        setUnlocked(true);
        setMyRole(profile.role);
        setMyCanModerate(!!profile.can_moderate);
        setMyUserId(data.session.user.id);
        setMyFirstName(profile.name || "");
        setMyLastName(profile.last_name || "");
        setMyAvatarUrl(profile.avatar_url || null);
        if (profile.role === "moderator") setScreen("reports");
        else if (profile.role === "business") setScreen("myEntities");
        else if (["editor", "super_editor"].includes(profile.role)) setScreen("database");
      } else {
        await supabase.auth.signOut();
      }
      setAuthChecked(true);
    })();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setUnlocked(false);
    setMyRole(null);
    setMyCanModerate(false);
    setMyUserId(null);
    setMyFirstName("");
    setMyLastName("");
    setMyAvatarUrl(null);
  };

  const handleUnlock = (role, canModerate, userId, firstName, lastName, avatarUrl) => {
    setUnlocked(true);
    setMyRole(role);
    setMyCanModerate(!!canModerate);
    setMyUserId(userId);
    setMyFirstName(firstName || "");
    setMyLastName(lastName || "");
    setMyAvatarUrl(avatarUrl || null);
    if (role === "moderator") setScreen("reports");
    else if (role === "business") setScreen("myEntities");
    else if (["editor", "super_editor"].includes(role)) setScreen("database");
  };

  if (!authChecked) {
    return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#F2F2E8" }}>Chargement...</div>;
  }

  if (!unlocked) {
    return <LoginScreen onUnlock={handleUnlock} />;
  }

  return (
    <MyRoleContext.Provider value={myRole}>
    <Layout
      current={screen}
      onNavigate={setScreen}
      onLogout={handleLogout}
      myRole={myRole}
      myCanModerate={myCanModerate}
      myUserId={myUserId}
      myFirstName={myFirstName}
      myLastName={myLastName}
      myAvatarUrl={myAvatarUrl}
      onSelectResult={(entityType, id) => {
        if (["venue", "drink", "brand", "producer"].includes(entityType)) {
          setViewedClaimEntity({ type: entityType, id });
          const screenByType = { venue: "venues", drink: "drinks", brand: "brands", producer: "breweries" };
          setScreen(screenByType[entityType]);
        } else if (entityType === "business") {
          setViewedBusinessAccountId(id);
          setScreen("businessAccountDetail");
        } else if (entityType === "user") {
          setViewedUserId(id);
          setScreen("users");
        } else if (entityType === "admin") {
          setViewedAdminId(id);
          setScreen("admins");
        }
      }}
    >
      {screen === "dashboard" && <Dashboard />}
      {screen === "database" && <DataBaseOverviewScreen onNavigate={setScreen} supabaseUrl={SUPABASE_PROJECT_URL} />}
      {screen === "venues" && (
        <VenuesScreen
          initialVenueId={viewedClaimEntity?.type === "venue" ? viewedClaimEntity.id : null}
          onInitialVenueOpened={() => setViewedClaimEntity(null)}
          myUserId={myUserId}
        />
      )}
      {screen === "drinks" && (
        <DrinksScreen initialDrinkId={viewedClaimEntity?.type === "drink" ? viewedClaimEntity.id : null} onInitialDrinkOpened={() => setViewedClaimEntity(null)} myUserId={myUserId} />
      )}
      {screen === "breweries" && (
        <BreweriesScreen
          initialBreweryId={viewedClaimEntity?.type === "producer" ? viewedClaimEntity.id : null}
          onInitialBreweryOpened={() => setViewedClaimEntity(null)}
          myUserId={myUserId}
        />
      )}
      {screen === "shops" && <ShopsScreen myUserId={myUserId} />}
      {screen === "events" && <EventsScreen myUserId={myUserId} />}
      {screen === "flash" && <FlashScreen myUserId={myUserId} />}
      {/* BibaClub, BibaCare, BibaRound, BibaJob : pages vides, prêtes pour plus tard (BibaPlay : la liste des jeux, PlayGamesScreen ; BibaMeet : les intentions et les seuils, MeetSettingsScreen). */}
      {screen === "club" && <ComingSoon title="BibaClub" twoTone />}
      {screen === "play" && <PlayGamesScreen />}
      {screen === "meet" && <MeetSettingsScreen />}
      {screen === "care" && <ComingSoon title="BibaCare" twoTone />}
      {screen === "round" && <ComingSoon title="BibaRound" twoTone />}
      {screen === "job" && <ComingSoon title="BibaJob" twoTone />}
      {screen === "officialStories" && <OfficialStoriesScreen myUserId={myUserId} />}
      {screen === "brands" && (
        <BrandsScreen initialBrandId={viewedClaimEntity?.type === "brand" ? viewedClaimEntity.id : null} onInitialBrandOpened={() => setViewedClaimEntity(null)} myUserId={myUserId} />
      )}
      {screen === "chatTeam" && <ChatTeamScreen myUserId={myUserId} myRole={myRole} initialPersonId={chatTeamTargetId} />}
      {screen === "chatUsers" && <ChatUsersScreen myUserId={myUserId} myRole={myRole} />}
      {screen === "chatBusiness" && <ChatBusinessScreen myUserId={myUserId} myRole={myRole} />}
      {screen === "stats" && <AnalyticsScreen onNavigate={setScreen} />}
      {screen === "finances" && <ComingSoon title="Finances" />}
      {screen === "marketing" && <MarketingScreen />}
      {screen === "homeTiles" && <HomeTilesScreen />}
      {screen === "claims" && (
        <ClaimsScreen
          onOpenEntity={(entityType, id) => {
            setViewedClaimEntity({ type: entityType, id });
            const screenByType = { venue: "venues", drink: "drinks", brand: "brands", producer: "breweries" };
            setScreen(screenByType[entityType]);
          }}
        />
      )}
      {screen === "businessAccounts" && (
        <BusinessAccountsScreen
          onOpenAccount={(id) => {
            setViewedBusinessAccountId(id);
            setScreen("businessAccountDetail");
          }}
        />
      )}
      {screen === "businessAccountDetail" && (
        <BusinessAccountDetailScreen accountId={viewedBusinessAccountId} onBack={() => setScreen("businessAccounts")} />
      )}
      {screen === "notifications" && <NotificationsScreen onOpenReports={() => setScreen("reports")} onOpenClaims={() => setScreen("claims")} onOpenEntityList={(s) => setScreen(s)} />}
      {screen === "admins" && (
        <CollaboratorsScreen
          initialAdminId={viewedAdminId}
          onInitialAdminOpened={() => setViewedAdminId(null)}
          onOpenChatWith={(id) => {
            setChatTeamTargetId(id);
            setScreen("chatTeam");
          }}
        />
      )}
      {screen === "users" && <UsersScreen initialUserId={viewedUserId} onInitialUserOpened={() => setViewedUserId(null)} />}
      {screen === "reports" && <ReportsScreen myUserId={myUserId} />}
      {screen === "audit" && <AuditLogScreen />}
      {screen === "myEntities" && <MyBusinessEntitiesScreen myUserId={myUserId} />}
      {screen === "countryRules" && <CountryRulesScreen />}
      {screen === "featureFlags" && <FeatureFlagsScreen />}
      {screen === "crashReports" && <CrashReportsScreen />}
      {screen === "myActivity" && <MyActivityScreen />}
      {screen === "settings" && <SettingsScreen myUserId={myUserId} onProfileUpdated={(updates) => updates.avatarUrl && setMyAvatarUrl(updates.avatarUrl)} />}
      {screen === "integrations" && <IntegrationsScreen />}
    </Layout>
    </MyRoleContext.Provider>
  );
}
