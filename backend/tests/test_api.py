"""Tests d'intégration complets de l'API FastAPI + SQLModel + JWT Refresh + Redis."""

from __future__ import annotations

import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DatabaseError
from sqlmodel import Session

from backend.main import create_app
from backend.models import Licence
from backend.security import escape_csv_cell
from backend.services import evaluer_licence


class ValmontFastApiTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test.db"
        self.app = create_app(
            database_url=f"sqlite:///{self.db_path}",
            redis_enabled=True,
            seed=True,
        )
        self.client = TestClient(self.app)
        self.client.__enter__()

    def tearDown(self) -> None:
        self.client.__exit__(None, None, None)
        self.tmpdir.cleanup()

    def request(
        self,
        method: str,
        path: str,
        body: dict[str, Any] | None = None,
        token: str | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> tuple[int, Any]:
        headers: dict[str, str] = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if extra_headers:
            headers.update(extra_headers)
        resp = self.client.request(method, path, json=body, headers=headers)
        ctype = resp.headers.get("content-type", "")
        if "application/json" in ctype:
            return resp.status_code, resp.json()
        return resp.status_code, resp.text

    def login(self, email: str, password: str = "Demo@2026!") -> tuple[str, dict[str, Any]]:
        status, data = self.request("POST", "/api/auth/connexion", {"email": email, "motdepasse": password})
        self.assertEqual(status, 200, f"Échec connexion {email}: {data}")
        return data["token"], data

    def test_01_editor_onboarding_and_single_use_key(self) -> None:
        st, etat = self.request("GET", "/api/editeur/etat")
        self.assertEqual(st, 200)
        self.assertFalse(etat["configured"])

        st, init_res = self.request("POST", "/api/editeur/initialiser", {"passcode": "EditeurSecret#2026"})
        self.assertEqual(st, 201)
        ed_token = init_res["token"]
        self.assertIn("refresh_token", init_res)

        st, _ = self.request("POST", "/api/editeur/initialiser", {"passcode": "AutreSecret#2026"})
        self.assertEqual(st, 409)

        st, gen = self.request("POST", "/api/editeur/licences", {"type": "limitee", "duree_mois": 6}, token=ed_token)
        self.assertEqual(st, 201)
        cle = gen["licence"]["cle"]

        st, chk = self.request("POST", "/api/auth/verifier-cle", {"cle": cle})
        self.assertEqual(st, 200)
        self.assertTrue(chk["valide"])

        st, ob = self.request(
            "POST",
            "/api/auth/onboarding",
            {
                "cle": cle,
                "nom": "Marc Ondo",
                "email": "marc@portgentil-tech.ga",
                "motdepasse": "MotDePasse#123",
                "magasin_nom": "Port-Gentil Commerce",
                "magasin_adresse": "Boulevard Léon Mba, Port-Gentil",
                "magasin_telephone": "+241 06 90 11 22",
                "secteur": "general",
            },
        )
        self.assertEqual(st, 201)
        self.assertEqual(ob["utilisateur"]["role"], "patron")
        self.assertEqual(ob["magasin"]["devise"], "XAF")
        self.assertEqual(ob["licence"]["statut"], "valide")
        self.assertIn("refresh_token", ob)

        st, reuse = self.request("POST", "/api/auth/verifier-cle", {"cle": cle})
        self.assertEqual(st, 409)
        self.assertEqual(reuse["code"], "CLE_DEJA_UTILISEE")

        token_b = ob["token"]
        st, arts_b = self.request("GET", "/api/articles", token=token_b)
        self.assertEqual(st, 200)
        self.assertEqual(arts_b["articles"], [])

        st, art_a_forbidden = self.request("GET", "/api/articles/1", token=token_b)
        self.assertIsNotNone(art_a_forbidden.get("erreur"))
        self.assertEqual(st, 404)

        st_g, emp_g = self.request(
            "POST",
            "/api/employes",
            {
                "nom": "Kevin Obame",
                "email": "kevin.gerant@portgentil-tech.ga",
                "motdepasse": "Secret#2026",
                "role": "gerant",
                "poste": "Gérant principal",
                "salaire": 260000,
            },
            token=token_b,
        )
        self.assertEqual(st_g, 201)
        self.assertEqual(emp_g["employe"]["role"], "gerant")

        st_c, emp_c = self.request(
            "POST",
            "/api/employes",
            {
                "nom": "Stéphanie Nze",
                "email": "stephanie.caisse@portgentil-tech.ga",
                "motdepasse": "Secret#2026",
                "role": "caisse",
                "poste": "Caissière comptoir",
                "salaire": 165000,
            },
            token=token_b,
        )
        self.assertEqual(st_c, 201)
        self.assertEqual(emp_c["employe"]["role"], "vendeur")

    def test_02_rbac_and_seller_privacy(self) -> None:
        token_patron, _ = self.login("patron@electrotech.ga")
        token_gerant, _ = self.login("gerant@electrotech.ga")
        token_koffi, koffi_data = self.login("caisse1@electrotech.ga")
        token_chloe, _ = self.login("caisse2@electrotech.ga")

        st, arts_v = self.request("GET", "/api/articles", token=token_koffi)
        self.assertEqual(st, 200)
        self.assertGreater(len(arts_v["articles"]), 0)
        self.assertNotIn("prix_achat", arts_v["articles"][0])

        st, arts_p = self.request("GET", "/api/articles", token=token_patron)
        self.assertEqual(st, 200)
        self.assertIn("prix_achat", arts_p["articles"][0])

        st, _ = self.request(
            "POST",
            "/api/articles",
            {"nom": "Test", "reference": "TST-01", "prix_achat": 1000, "prix_vente": 2000, "quantite": 5},
            token=token_koffi,
        )
        self.assertEqual(st, 403)
        st, _ = self.request("GET", "/api/journal", token=token_koffi)
        self.assertEqual(st, 403)
        st, _ = self.request("GET", "/api/tracabilite/articles/1", token=token_koffi)
        self.assertEqual(st, 403)
        st, _ = self.request("POST", "/api/ventes/1/annuler", {"motif": "Test non autorisé"}, token=token_koffi)
        self.assertEqual(st, 403)

        st, dash_v = self.request("GET", "/api/dashboard", token=token_koffi)
        self.assertEqual(st, 200)
        self.assertNotIn("benefice_total", dash_v)

        st, ventes_chloe = self.request("GET", "/api/ventes", token=token_chloe)
        self.assertEqual(st, 200)
        chloe_emp_id = next(v["employe_id"] for v in ventes_chloe["ventes"])
        self.assertTrue(all(v["employe_id"] == chloe_emp_id for v in ventes_chloe["ventes"]))
        self.assertNotEqual(chloe_emp_id, koffi_data["utilisateur"]["employe_id"])

        st, _ = self.request("GET", "/api/ventes/2", token=token_koffi)
        self.assertEqual(st, 403)

        st, _ = self.request("GET", "/api/employes", token=token_gerant)
        self.assertEqual(st, 403)
        st, _ = self.request("POST", "/api/licences/renouveler", {"cle": "ELTC-12M-DEMO-0001"}, token=token_gerant)
        self.assertEqual(st, 403)
        st, j_gerant = self.request("GET", "/api/journal", token=token_gerant)
        self.assertEqual(st, 200)
        self.assertGreater(j_gerant["total"], 0)

    def test_03_stock_rules_sales_cancellation_and_purchases(self) -> None:
        token_gerant, _ = self.login("gerant@electrotech.ga")
        token_koffi, _ = self.login("caisse1@electrotech.ga")

        st, art1 = self.request("GET", "/api/articles/1", token=token_gerant)
        self.assertEqual(st, 200)
        stock_initial = art1["article"]["quantite"]

        st, err_stock = self.request(
            "POST",
            "/api/ventes",
            {"lignes": [{"article_id": 1, "quantite": stock_initial + 5}], "mode_paiement": "especes"},
            token=token_koffi,
        )
        self.assertEqual(st, 400)
        self.assertEqual(err_stock["code"], "STOCK_INSUFFISANT")

        st, vente_ok = self.request(
            "POST",
            "/api/ventes",
            {
                "lignes": [{"article_id": 1, "quantite": 2, "prix_unitaire": 100}],
                "remise": 5000,
                "mode_paiement": "mobile_money",
            },
            token=token_koffi,
        )
        self.assertEqual(st, 201)
        vid = vente_ok["vente"]["id"]
        self.assertEqual(vente_ok["vente"]["total"], art1["article"]["prix_vente"] * 2 - 5000)
        self.assertNotIn("benefice", vente_ok["vente"])

        _, art1_after = self.request("GET", "/api/articles/1", token=token_gerant)
        self.assertEqual(art1_after["article"]["quantite"], stock_initial - 2)

        st, _ = self.request("POST", f"/api/ventes/{vid}/annuler", {"motif": "non"}, token=token_gerant)
        self.assertEqual(st, 400)

        st, ann_res = self.request(
            "POST",
            f"/api/ventes/{vid}/annuler",
            {"motif": "Erreur de caisse constatée par le client"},
            token=token_gerant,
        )
        self.assertEqual(st, 200)
        self.assertEqual(ann_res["vente"]["statut"], "annulee")
        _, art1_restored = self.request("GET", "/api/articles/1", token=token_gerant)
        self.assertEqual(art1_restored["article"]["quantite"], stock_initial)

        st, achat_res = self.request(
            "POST",
            "/api/achats",
            {
                "fournisseur_id": 1,
                "lignes": [{"article_id": 1, "quantite": 3, "prix_achat": 605000}],
            },
            token=token_gerant,
        )
        self.assertEqual(st, 201)
        self.assertEqual(achat_res["achat"]["total"], 3 * 605000)
        _, art1_bought = self.request("GET", "/api/articles/1", token=token_gerant)
        self.assertEqual(art1_bought["article"]["quantite"], stock_initial + 3)
        self.assertEqual(art1_bought["article"]["prix_achat"], 605000)

    def test_04_traceability_and_immutable_journal(self) -> None:
        token_patron, _ = self.login("patron@electrotech.ga")

        _, a7 = self.request("GET", "/api/articles/7", token=token_patron)
        art7 = a7["article"]
        st, _ = self.request(
            "PUT",
            "/api/articles/7",
            {
                "nom": art7["nom"],
                "reference": art7["reference"],
                "code_barres": art7["code_barres"],
                "categorie_id": art7["categorie_id"],
                "prix_achat": art7["prix_achat"],
                "prix_vente": 32000,
                "quantite": art7["quantite"],
                "seuil_alerte": art7["seuil_alerte"],
            },
            token=token_patron,
        )
        self.assertEqual(st, 200)

        st, tr_art = self.request("GET", "/api/tracabilite/articles/1", token=token_patron)
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(tr_art["ventes"]), 1)
        self.assertEqual(tr_art["ventes"][0]["employe_nom"], "Loïc Bongo-Mba")

        st, tr_emp = self.request("GET", "/api/tracabilite/employes/3", token=token_patron)
        self.assertEqual(st, 200)
        self.assertGreater(tr_emp["resume"]["chiffre_affaires"], 0)
        self.assertGreater(len(tr_emp["articles_vendus"]), 0)

        st, tr_v = self.request("GET", "/api/tracabilite/ventes/3", token=token_patron)
        self.assertEqual(st, 200)
        self.assertEqual(tr_v["vente"]["statut"], "annulee")
        self.assertGreaterEqual(len(tr_v["mouvements"]), 2)

        with Session(self.app.state.engine) as session:
            with self.assertRaises(DatabaseError):
                session.exec(text("UPDATE journal SET action = 'suppression' WHERE id = 1"))  # type: ignore[arg-type]
                session.commit()
            session.rollback()
            with self.assertRaises(DatabaseError):
                session.exec(text("DELETE FROM journal WHERE id = 1"))  # type: ignore[arg-type]
                session.commit()
            session.rollback()

        st, _ = self.request("DELETE", "/api/journal/1", token=token_patron)
        self.assertEqual(st, 404)

    def test_05_license_warning_expiration_readonly_and_renewal(self) -> None:
        _, ed = self.request("POST", "/api/editeur/initialiser", {"passcode": "EditeurSecret#2026"})
        ed_tok = ed["token"]
        _, gen = self.request("POST", "/api/editeur/licences", {"type": "limitee", "duree_mois": 1}, token=ed_tok)
        cle1 = gen["licence"]["cle"]
        _, ob = self.request(
            "POST",
            "/api/auth/onboarding",
            {
                "cle": cle1,
                "nom": "Claire Nguema",
                "email": "claire@libreville-elec.ga",
                "motdepasse": "Secret#2026",
                "magasin_nom": "Libreville Électro",
            },
        )
        tok = ob["token"]
        mag_id = ob["magasin"]["id"]

        st, art = self.request(
            "POST",
            "/api/articles",
            {"nom": "Câble USB-C", "reference": "CAB-USBC", "prix_achat": 1000, "prix_vente": 2500, "quantite": 10},
            token=tok,
        )
        self.assertEqual(st, 201)
        aid = art["article"]["id"]

        with Session(self.app.state.engine) as session:
            from sqlmodel import select as sm_select
            dans_4j = (datetime.now(timezone.utc) + timedelta(days=4)).strftime("%Y-%m-%d %H:%M:%S")
            lic = session.exec(sm_select(Licence).where(Licence.magasin_id == mag_id)).first()
            assert lic is not None
            lic.date_expiration = dans_4j
            session.add(lic)
            session.commit()
        self.app.state.cache.invalidate_store(mag_id, include_licence=True)

        st, lic_warn = self.request("GET", "/api/licence/statut", token=tok)
        self.assertEqual(st, 200)
        self.assertEqual(lic_warn["statut"], "bientot_expiree")
        self.assertTrue(lic_warn["alerte_expiration"])
        self.assertFalse(lic_warn["lecture_seule"])

        with Session(self.app.state.engine) as session:
            from sqlmodel import select as sm_select
            hier = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d %H:%M:%S")
            lic = session.exec(sm_select(Licence).where(Licence.magasin_id == mag_id)).first()
            assert lic is not None
            lic.date_expiration = hier
            session.add(lic)
            session.commit()
        self.app.state.cache.invalidate_store(mag_id, include_licence=True)

        st, _ = self.request("GET", "/api/articles", token=tok)
        self.assertEqual(st, 200)
        st, csv_body = self.request("GET", "/api/rapports/export.csv?type=stock", token=tok)
        self.assertEqual(st, 200)
        self.assertIn("CAB-USBC", csv_body)

        st, blocked = self.request(
            "POST",
            "/api/ventes",
            {"lignes": [{"article_id": aid, "quantite": 1}], "mode_paiement": "especes"},
            token=tok,
        )
        self.assertEqual(st, 403)
        self.assertEqual(blocked["code"], "LICENCE_EXPIREE")

        _, gen2 = self.request("POST", "/api/editeur/licences", {"type": "limitee", "duree_mois": 12}, token=ed_tok)
        cle2 = gen2["licence"]["cle"]
        st, ren = self.request("POST", "/api/licences/renouveler", {"cle": cle2}, token=tok)
        self.assertEqual(st, 200)
        self.assertFalse(ren["licence"]["lecture_seule"])

        st, vente_after = self.request(
            "POST",
            "/api/ventes",
            {"lignes": [{"article_id": aid, "quantite": 1}], "mode_paiement": "especes"},
            token=tok,
        )
        self.assertEqual(st, 201)
        self.assertEqual(vente_after["vente"]["total"], 2500)

        st, _ = self.request("PATCH", f"/api/editeur/licences/{gen2['licence']['id']}/revoquer", token=ed_tok)
        self.assertEqual(st, 200)
        with Session(self.app.state.engine) as session:
            self.assertTrue(evaluer_licence(session, mag_id, cache=self.app.state.cache)["lecture_seule"])

    def test_06_csv_formula_injection_escaping(self) -> None:
        self.assertEqual(escape_csv_cell("=CMD()"), "'=CMD()")
        self.assertEqual(escape_csv_cell("+123"), "'+123")
        self.assertEqual(escape_csv_cell("-45"), "'-45")
        self.assertEqual(escape_csv_cell("@SUM"), "'@SUM")

    def test_07_proxied_origin_login(self) -> None:
        st_ok, data_ok = self.request(
            "POST",
            "/api/auth/connexion",
            {"email": "patron@electrotech.ga", "motdepasse": "Demo@2026!"},
            extra_headers={
                "Origin": "https://ais-dev-example.europe-west2.run.app",
                "X-Forwarded-Host": "ais-dev-example.europe-west2.run.app",
            },
        )
        self.assertEqual(st_ok, 200)
        self.assertIn("token", data_ok)

        st_bad, _ = self.request(
            "POST",
            "/api/auth/connexion",
            {"email": "patron@electrotech.ga", "motdepasse": "Demo@2026!"},
            extra_headers={
                "Origin": "https://malicious.example.com",
                "X-Forwarded-Host": "ais-dev-example.europe-west2.run.app",
            },
        )
        self.assertEqual(st_bad, 403)

    def test_08_editor_super_admin_stores_crud_and_isolation(self) -> None:
        patron_tok, _ = self.login("patron@electrotech.ga")
        st_forbidden, _ = self.request("GET", "/api/editeur/magasins", token=patron_tok)
        self.assertEqual(st_forbidden, 403)

        st, ed = self.request("POST", "/api/editeur/initialiser", {"passcode": "EditeurSecret#2026"})
        self.assertEqual(st, 201)
        ed_tok = ed["token"]

        st, lst = self.request("GET", "/api/editeur/magasins", token=ed_tok)
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(lst["magasins"]), 1)

        st, created = self.request(
            "POST",
            "/api/editeur/magasins",
            {
                "magasin_nom": "Marché Nyanga",
                "adresse": "Tchibanga Centre",
                "telephone": "+241 06 88 99 00",
                "devise": "XAF",
                "secteur": "alimentation",
                "nom": "Brice Moundounga",
                "email": "brice@marchenyanga.ga",
                "motdepasse": "Secret#123",
                "type_licence": "limitee",
                "duree_mois": 6,
            },
            token=ed_tok,
        )
        self.assertEqual(st, 201)
        new_mag_id = created["magasin"]["id"]

        st_b, tok_b = self.request(
            "POST",
            "/api/auth/connexion",
            {"email": "brice@marchenyanga.ga", "motdepasse": "Secret#123"},
        )
        self.assertEqual(st_b, 200)
        st_cat, cats_b = self.request("GET", "/api/categories", token=tok_b["token"])
        self.assertEqual(st_cat, 200)
        cat_names = [c["nom"] for c in cats_b["categories"]]
        self.assertIn("Épicerie", cat_names)
        self.assertIn("Boissons", cat_names)
        self.assertNotIn("Téléphones", cat_names)

        st, updated = self.request(
            "PATCH",
            f"/api/editeur/magasins/{new_mag_id}",
            {"nom": "Nyanga Commerce Plus", "adresse": "Quartier Panga", "telephone": "+241 07 11 22 33", "devise": "XAF"},
            token=ed_tok,
        )
        self.assertEqual(st, 200)
        self.assertEqual(updated["magasin"]["nom"], "Nyanga Commerce Plus")

        st, susp = self.request(
            "PATCH",
            f"/api/editeur/magasins/{new_mag_id}/suspension",
            {"suspendu": True},
            token=ed_tok,
        )
        self.assertEqual(st, 200)
        self.assertTrue(susp["magasin"]["suspendu"])
        st_login_susp, _ = self.request(
            "POST", "/api/auth/connexion", {"email": "brice@marchenyanga.ga", "motdepasse": "Secret#123"}
        )
        self.assertEqual(st_login_susp, 403)

        st, unsusp = self.request(
            "PATCH",
            f"/api/editeur/magasins/{new_mag_id}/suspension",
            {"suspendu": False},
            token=ed_tok,
        )
        self.assertEqual(st, 200)
        self.assertFalse(unsusp["magasin"]["suspendu"])

        st, _ = self.request(
            "PATCH",
            f"/api/editeur/magasins/{new_mag_id}/patron-motdepasse",
            {"motdepasse": "Nouveau#456"},
            token=ed_tok,
        )
        self.assertEqual(st, 200)
        self.login("brice@marchenyanga.ga", "Nouveau#456")

        st, lic_res = self.request(
            "POST",
            f"/api/editeur/magasins/{new_mag_id}/licence",
            {"type": "vie"},
            token=ed_tok,
        )
        self.assertEqual(st, 201)
        self.assertEqual(lic_res["magasin"]["licence_statut"]["licence"]["type"], "vie")

        st, del_res = self.request("DELETE", f"/api/editeur/magasins/{new_mag_id}", token=ed_tok)
        self.assertEqual(st, 200)
        self.assertTrue(del_res["supprime"])

        st_gone, _ = self.request("GET", f"/api/editeur/magasins/{new_mag_id}", token=ed_tok)
        self.assertEqual(st_gone, 404)

        self.login("patron@electrotech.ga")
        with Session(self.app.state.engine) as session:
            with self.assertRaises(DatabaseError):
                session.exec(text("DELETE FROM journal WHERE magasin_id = 1"))  # type: ignore[arg-type]
                session.commit()
            session.rollback()

    def test_09_jwt_access_and_refresh_token_rotation_and_logout(self) -> None:
        access1, login_data = self.login("patron@electrotech.ga")
        refresh1 = login_data["refresh_token"]
        self.assertTrue(access1)
        self.assertTrue(refresh1)
        self.assertNotEqual(access1, refresh1)

        # Un refresh token ne doit pas passer comme access token sur une route protégée
        st_wrong_type, _ = self.request("GET", "/api/auth/moi", token=refresh1)
        self.assertEqual(st_wrong_type, 401)

        # Rotation via /api/auth/refresh -> renvoie nouveau access + nouveau refresh
        st_ref, ref_data = self.request("POST", "/api/auth/refresh", {"refresh_token": refresh1})
        self.assertEqual(st_ref, 200)
        access2 = ref_data["token"]
        refresh2 = ref_data["refresh_token"]
        self.assertNotEqual(refresh1, refresh2)

        # Réutilisation de l'ancien refresh token révoqué -> refusée (401)
        st_reuse, _ = self.request("POST", "/api/auth/refresh", {"refresh_token": refresh1})
        self.assertEqual(st_reuse, 401)

        # Le nouvel access token fonctionne
        st_me, me_data = self.request("GET", "/api/auth/moi", token=access2)
        self.assertEqual(st_me, 200)
        self.assertEqual(me_data["utilisateur"]["email"], "patron@electrotech.ga")

        # Déconnexion -> révoque access2 (blacklist Redis) ET refresh2
        st_out, _ = self.request(
            "POST",
            "/api/auth/deconnexion",
            {"refresh_token": refresh2},
            token=access2,
        )
        self.assertEqual(st_out, 200)

        st_after_logout, _ = self.request("GET", "/api/auth/moi", token=access2)
        self.assertEqual(st_after_logout, 401)
        st_ref_after_logout, _ = self.request("POST", "/api/auth/refresh", {"refresh_token": refresh2})
        self.assertEqual(st_ref_after_logout, 401)

        # Refresh token éditeur
        st_ed, ed = self.request("POST", "/api/editeur/initialiser", {"passcode": "EditeurSecret#2026"})
        self.assertEqual(st_ed, 201)
        ed_ref1 = ed["refresh_token"]
        st_ed_ref, ed_ref_data = self.request("POST", "/api/editeur/refresh", {"refresh_token": ed_ref1})
        self.assertEqual(st_ed_ref, 200)
        self.assertNotEqual(ed_ref1, ed_ref_data["refresh_token"])

        st_ed_old, _ = self.request("POST", "/api/editeur/refresh", {"refresh_token": ed_ref1})
        self.assertEqual(st_ed_old, 401)

    def test_10_redis_caching_and_invalidation(self) -> None:
        st_sante, sante = self.request("GET", "/api/sante")
        self.assertEqual(st_sante, 200)
        self.assertEqual(sante["framework"], "fastapi")
        self.assertEqual(sante["orm"], "sqlmodel")
        self.assertEqual(sante["redis"], "connected")

        patron_tok, login_data = self.login("patron@electrotech.ga")
        mag_id = login_data["magasin"]["id"]

        # Premier appel dashboard -> peuple le cache Redis
        st_d1, dash1 = self.request("GET", "/api/dashboard", token=patron_tok)
        self.assertEqual(st_d1, 200)
        ca_before = dash1["ca_jour"]
        ver_before = self.app.state.cache.get_store_version(mag_id)
        cached_dash = self.app.state.cache.get_json(f"vg:dashboard:{mag_id}:v{ver_before}:patron:all")
        self.assertIsNotNone(cached_dash)

        # Création d'une vente -> doit invalider la version de cache du magasin et mettre à jour le dashboard
        st_v, _ = self.request(
            "POST",
            "/api/ventes",
            {"lignes": [{"article_id": 6, "quantite": 1}], "mode_paiement": "especes"},
            token=patron_tok,
        )
        self.assertEqual(st_v, 201)
        ver_after = self.app.state.cache.get_store_version(mag_id)
        self.assertGreater(ver_after, ver_before)

        st_d2, dash2 = self.request("GET", "/api/dashboard", token=patron_tok)
        self.assertEqual(st_d2, 200)
        self.assertEqual(dash2["ca_jour"], ca_before + 165000)

    def test_11_enriched_invoice_fields_and_store_fiscal_settings(self) -> None:
        patron_tok, _ = self.login("patron@electrotech.ga")
        st_up, mag_up = self.request(
            "PUT",
            "/api/magasin",
            {
                "nom": "ÉlectroTech Libreville",
                "adresse": "Boulevard Triomphal, Libreville",
                "telephone": "+241 07 12 34 56",
                "email": "contact@electrotech.ga",
                "nif_rccm": "NIF 12345-G / RCCM LBV-2026-B-01",
                "pied_facture": "Garantie constructeur 12 mois. Échange sous 7 jours avec facture.",
                "taux_tva": 18,
                "devise": "XAF",
            },
            token=patron_tok,
        )
        self.assertEqual(st_up, 200)
        self.assertEqual(mag_up["magasin"]["nif_rccm"], "NIF 12345-G / RCCM LBV-2026-B-01")
        self.assertEqual(mag_up["magasin"]["taux_tva"], 18)

        # Créer client complet avec adresse et e-mail
        st_cl, cl_res = self.request(
            "POST",
            "/api/clients",
            {
                "nom": "Société Ogooué Services",
                "telephone": "+241 06 55 44 33",
                "email": "achats@ogooue.ga",
                "adresse": "Quartier Louis, Libreville",
            },
            token=patron_tok,
        )
        self.assertEqual(st_cl, 201)
        cid = cl_res["client"]["id"]

        # Vente avec montant_recu insuffisant -> 400
        st_bad, _ = self.request(
            "POST",
            "/api/ventes",
            {
                "client_id": cid,
                "lignes": [{"article_id": 6, "quantite": 1}],
                "mode_paiement": "especes",
                "montant_recu": 50000,
            },
            token=patron_tok,
        )
        self.assertEqual(st_bad, 400)

        # Vente valide avec montant_recu, monnaie rendue et note
        st_ok, v_res = self.request(
            "POST",
            "/api/ventes",
            {
                "client_id": cid,
                "lignes": [{"article_id": 1, "quantite": 1}],
                "remise": 0,
                "mode_paiement": "especes",
                "montant_recu": 750000,
                "note": "Livré avec garantie scellée et chargeur d'origine.",
            },
            token=patron_tok,
        )
        self.assertEqual(st_ok, 201)
        vente = v_res["vente"]
        self.assertEqual(vente["montant_recu"], 750000)
        self.assertEqual(vente["monnaie_rendue"], 750000 - vente["total"])
        self.assertEqual(vente["client_telephone"], "+241 06 55 44 33")
        self.assertEqual(vente["client_adresse"], "Quartier Louis, Libreville")
        self.assertEqual(vente["client_email"], "achats@ogooue.ga")
        self.assertTrue(vente["employe_poste"])
        self.assertIn("article_imei", vente["lignes"][0])

    def test_12_pending_purchase_receipt_client_history_and_password_change(self) -> None:
        gerant_tok, _ = self.login("gerant@electrotech.ga")
        koffi_tok, _ = self.login("caisse1@electrotech.ga")

        _, art_before = self.request("GET", "/api/articles/2", token=gerant_tok)
        qty_before = art_before["article"]["quantite"]

        # Création d'une commande en attente (ne modifie pas encore le stock)
        st_p, p_res = self.request(
            "POST",
            "/api/achats",
            {
                "fournisseur_id": 1,
                "statut": "en_attente",
                "lignes": [{"article_id": 2, "quantite": 4, "prix_achat": 510000}],
            },
            token=gerant_tok,
        )
        self.assertEqual(st_p, 201)
        aid = p_res["achat"]["id"]
        self.assertEqual(p_res["achat"]["statut"], "en_attente")

        _, art_pending = self.request("GET", "/api/articles/2", token=gerant_tok)
        self.assertEqual(art_pending["article"]["quantite"], qty_before)

        # Réception de la commande -> stock incrémenté
        st_rec, rec_res = self.request("PATCH", f"/api/achats/{aid}/recevoir", token=gerant_tok)
        self.assertEqual(st_rec, 200)
        self.assertEqual(rec_res["achat"]["statut"], "recu")
        _, art_after = self.request("GET", "/api/articles/2", token=gerant_tok)
        self.assertEqual(art_after["article"]["quantite"], qty_before + 4)

        # Historique client et stats dans /api/clients + export CSV clients
        st_cls, cls_data = self.request("GET", "/api/clients", token=gerant_tok)
        self.assertEqual(st_cls, 200)
        self.assertIn("nb_achats", cls_data["clients"][0])
        self.assertIn("total_depense", cls_data["clients"][0])

        st_hist, hist_data = self.request("GET", "/api/clients/1/ventes", token=gerant_tok)
        self.assertEqual(st_hist, 200)
        self.assertIn("ventes", hist_data)

        st_csv, csv_cl = self.request("GET", "/api/rapports/export.csv?type=clients", token=gerant_tok)
        self.assertEqual(st_csv, 200)
        self.assertIn("Total", csv_cl)

        # Changement de mot de passe utilisateur
        st_bad_pw, _ = self.request(
            "POST",
            "/api/auth/changer-mot-de-passe",
            {"ancien_motdepasse": "MauvaisPass", "nouveau_motdepasse": "NouveauPass#99"},
            token=koffi_tok,
        )
        self.assertEqual(st_bad_pw, 400)

        st_ok_pw, _ = self.request(
            "POST",
            "/api/auth/changer-mot-de-passe",
            {"ancien_motdepasse": "Demo@2026!", "nouveau_motdepasse": "NouveauPass#99"},
            token=koffi_tok,
        )
        self.assertEqual(st_ok_pw, 200)
        self.login("caisse1@electrotech.ga", "NouveauPass#99")

    def test_13_dashboard_valuation_and_seller_privacy(self) -> None:
        patron_tok, _ = self.login("patron@electrotech.ga")
        koffi_tok, _ = self.login("caisse1@electrotech.ga")

        st_p, dash_p = self.request("GET", "/api/dashboard", token=patron_tok)
        self.assertEqual(st_p, 200)
        self.assertIn("benefice_net_mois", dash_p)
        self.assertIn("valeur_stock_achat", dash_p)
        self.assertIn("valeur_stock_vente", dash_p)
        self.assertIn("repartition_paiements", dash_p)
        self.assertGreater(dash_p["valeur_stock_vente"], dash_p["valeur_stock_achat"])

        st_v, dash_v = self.request("GET", "/api/dashboard", token=koffi_tok)
        self.assertEqual(st_v, 200)
        self.assertNotIn("valeur_stock_achat", dash_v)
        self.assertNotIn("benefice_net_mois", dash_v)
        self.assertNotIn("repartition_paiements", dash_v)


if __name__ == "__main__":
    unittest.main()
