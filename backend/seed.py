"""Jeu de données de démonstration complet (ÉlectroTech Libreville, devise FCFA / XAF) via SQLModel."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlmodel import Session, select

from backend.models import (
    Achat,
    AchatLigne,
    Article,
    Categorie,
    Client,
    Depense,
    Employe,
    Fournisseur,
    Journal,
    Licence,
    Ligne,
    Magasin,
    Mouvement,
    User,
    Vente,
)
from backend.security import hash_password


def seed_demo_data(session: Session) -> None:
    """Peuple la base avec un magasin complet si aucune donnée n'existe encore."""
    existing = session.exec(select(func.count()).select_from(User)).one()
    if existing > 0:
        return

    now = datetime.now(timezone.utc)
    d_minus = lambda days: (now - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    day_minus = lambda days: (now - timedelta(days=days)).strftime("%Y-%m-%d")

    try:
        pw = hash_password("Demo@2026!")
        u_patron = User(nom="Ornella Mba Ondo", email="patron@electrotech.ga", motdepasse=pw, role="patron", actif=1)
        u_gerant = User(nom="Rodrigue Ndong", email="gerant@electrotech.ga", motdepasse=pw, role="gerant", actif=1)
        u_vend1 = User(nom="Loïc Bongo-Mba", email="caisse1@electrotech.ga", motdepasse=pw, role="vendeur", actif=1)
        u_vend2 = User(nom="Maëva Nzoghe", email="caisse2@electrotech.ga", motdepasse=pw, role="vendeur", actif=1)
        session.add_all([u_patron, u_gerant, u_vend1, u_vend2])
        session.flush()

        mag = Magasin(
            nom="ÉlectroTech Libreville",
            adresse="Boulevard Triomphal, Quartier Glass, Libreville",
            telephone="+241 06 42 18 90",
            logo="",
            devise="XAF",
            patron_id=int(u_patron.id or 0),
        )
        session.add(mag)
        session.flush()
        mag_id = int(mag.id or 0)

        e_patron = Employe(user_id=int(u_patron.id or 0), magasin_id=mag_id, poste="Directrice / Patronne", salaire=None, date_embauche="2024-01-10")
        e_gerant = Employe(user_id=int(u_gerant.id or 0), magasin_id=mag_id, poste="Responsable Stock & Achats", salaire=285000, date_embauche="2024-03-01")
        e_vend1 = Employe(user_id=int(u_vend1.id or 0), magasin_id=mag_id, poste="Caissier Principal", salaire=185000, date_embauche="2024-06-15")
        e_vend2 = Employe(user_id=int(u_vend2.id or 0), magasin_id=mag_id, poste="Caissière Comptoir", salaire=165000, date_embauche="2025-02-01")
        session.add_all([e_patron, e_gerant, e_vend1, e_vend2])
        session.flush()

        session.add_all([
            Licence(cle="ELTC-VIE-2026-ORNELLA", magasin_id=mag_id, type="vie", duree_mois=None, date_activation=d_minus(90), date_expiration=None, active=1),
            Licence(cle="ELTC-12M-DEMO-0001", type="limitee", duree_mois=12, active=1),
            Licence(cle="ELTC-06M-DEMO-0002", type="limitee", duree_mois=6, active=1),
            Licence(cle="ELTC-01M-DEMO-0003", type="limitee", duree_mois=1, active=1),
        ])

        cats: dict[str, int] = {}
        for c_nom in ("Téléphones", "Ordinateurs", "Accessoires", "Pièces détachées"):
            cat = Categorie(nom=c_nom, magasin_id=mag_id)
            session.add(cat)
            session.flush()
            cats[c_nom] = int(cat.id or 0)

        f1 = Fournisseur(nom="Gabon Mobile Import", telephone="+241 01 74 22 33", adresse="Zone Industrielle d'Oloumi, Libreville", magasin_id=mag_id)
        f2 = Fournisseur(nom="Ogooué Tech Distribution", telephone="+241 07 45 88 12", adresse="Centre-ville, Port-Gentil", magasin_id=mag_id)
        c1 = Client(nom="Cédric Aubame", telephone="+241 06 24 45 78", magasin_id=mag_id)
        c2 = Client(nom="Estuaire Services SARL", telephone="+241 01 77 88 90", magasin_id=mag_id)
        c3 = Client(nom="Prisca Moukagni", telephone="+241 07 55 31 09", magasin_id=mag_id)
        session.add_all([f1, f2, c1, c2, c3])
        session.flush()

        articles_seed = [
            ("iPhone 15 Pro 256Go Titane", "TEL-IP15P-256", "3591234560011", cats["Téléphones"], 610000, 745000, 6, 3, "IMEI-35901122334455"),
            ("Samsung Galaxy S24 128Go", "TEL-SGS24-128", "8806095123450", cats["Téléphones"], 415000, 510000, 8, 3, "IMEI-35887766554433"),
            ("Redmi Note 13 Pro 256Go", "TEL-RN13P-256", "6941812754321", cats["Téléphones"], 155000, 198000, 2, 4, ""),
            ("MacBook Air M3 13\" 16Go/512Go", "ORD-MBAM3-512", "1959491122334", cats["Ordinateurs"], 820000, 985000, 4, 2, "SN-C02ZK123MD6R"),
            ("HP EliteBook 840 G10 i7", "ORD-HPE840-G10", "1974978844112", cats["Ordinateurs"], 490000, 620000, 5, 2, "SN-5CD3459812"),
            ("AirPods Pro 2e Génération USB-C", "ACC-APP2-USBC", "1959490521102", cats["Accessoires"], 125000, 165000, 11, 4, ""),
            ("Chargeur Rapide GaN 65W Anker", "ACC-ANK-65W", "1946441234567", cats["Accessoires"], 18000, 29000, 18, 5, ""),
            ("PowerBank 20 000mAh 45W", "ACC-PBK-20K", "6934177788990", cats["Accessoires"], 22000, 35000, 3, 5, ""),
            ("Écran OLED Origine iPhone 14", "PCE-ECR-IP14", "7001002003001", cats["Pièces détachées"], 48000, 75000, 7, 3, ""),
            ("Batterie MacBook Pro A2338", "PCE-BAT-A2338", "7001002003002", cats["Pièces détachées"], 38000, 65000, 1, 3, ""),
        ]
        art_ids: list[int] = []
        for nom, ref, cb, cid, pa, pv, qty, seuil, imei in articles_seed:
            art = Article(
                nom=nom,
                reference=ref,
                code_barres=cb,
                categorie_id=cid,
                prix_achat=pa,
                prix_vente=pv,
                quantite=qty,
                seuil_alerte=seuil,
                imei_ou_serie=imei,
                photo="",
                magasin_id=mag_id,
            )
            session.add(art)
            session.flush()
            art_ids.append(int(art.id or 0))

        achat = Achat(
            date=d_minus(12),
            fournisseur_id=f1.id,
            employe_id=int(e_gerant.id or 0),
            total=610000 * 4 + 415000 * 5,
            statut="recu",
            magasin_id=mag_id,
        )
        session.add(achat)
        session.flush()
        achat_id = int(achat.id or 0)
        session.add_all([
            AchatLigne(achat_id=achat_id, article_id=art_ids[0], quantite=4, prix_achat=610000),
            AchatLigne(achat_id=achat_id, article_id=art_ids[1], quantite=5, prix_achat=415000),
            Mouvement(article_id=art_ids[0], type="entree", quantite=4, motif=f"Réception achat #{achat_id}", date=d_minus(12), employe_id=int(e_gerant.id or 0), achat_id=achat_id, magasin_id=mag_id),
            Mouvement(article_id=art_ids[1], type="entree", quantite=5, motif=f"Réception achat #{achat_id}", date=d_minus(12), employe_id=int(e_gerant.id or 0), achat_id=achat_id, magasin_id=mag_id),
        ])

        ventes_demo = [
            (d_minus(6), c1.id, int(e_vend1.id or 0), 745000 + 29000, 0, "mobile_money", "validee", None, None, None, [
                (art_ids[0], 1, 745000, 610000),
                (art_ids[6], 1, 29000, 18000),
            ]),
            (d_minus(3), c2.id, int(e_vend2.id or 0), 620000 * 2 - 20000, 20000, "virement", "validee", None, None, None, [
                (art_ids[4], 2, 620000, 490000),
            ]),
            (d_minus(2), c3.id, int(e_vend1.id or 0), 510000, 0, "especes", "annulee", int(e_gerant.id or 0), d_minus(2), "Client a changé pour le modèle 256Go", [
                (art_ids[1], 1, 510000, 415000),
            ]),
            (d_minus(0), c3.id, int(e_vend1.id or 0), 165000 + 35000, 0, "mobile_money", "validee", None, None, None, [
                (art_ids[5], 1, 165000, 125000),
                (art_ids[7], 1, 35000, 22000),
            ]),
        ]
        for v_date, cid, eid, tot, rem, mp, st, ann_par, d_ann, m_ann, lines in ventes_demo:
            vente = Vente(
                date=v_date,
                client_id=cid,
                employe_id=eid,
                total=tot,
                remise=rem,
                mode_paiement=mp,
                statut=st,
                annulee_par=ann_par,
                date_annulation=d_ann,
                motif_annulation=m_ann,
                magasin_id=mag_id,
            )
            session.add(vente)
            session.flush()
            vid = int(vente.id or 0)
            for aid, q, pu, pa in lines:
                session.add(Ligne(vente_id=vid, article_id=aid, quantite=q, prix_unitaire=pu, prix_achat_unitaire=pa))
                session.add(Mouvement(article_id=aid, type="sortie", quantite=-q, motif=f"Vente #{vid}", date=v_date, employe_id=eid, vente_id=vid, magasin_id=mag_id))
                if st == "annulee":
                    session.add(Mouvement(article_id=aid, type="annulation", quantite=q, motif=f"Annulation vente #{vid} : {m_ann}", date=d_ann or v_date, employe_id=ann_par or eid, vente_id=vid, magasin_id=mag_id))

        for lib, mnt, cat, dt, eid in (
            ("Loyer boutique Quartier Glass", 350000, "Loyer", day_minus(15), int(e_patron.id or 0)),
            ("Facture SEEG Électricité", 68500, "Énergie", day_minus(5), int(e_gerant.id or 0)),
            ("Connexion Fibre Gabon Télécom", 45000, "Télécoms", day_minus(2), int(e_gerant.id or 0)),
        ):
            session.add(Depense(libelle=lib, montant=mnt, categorie=cat, date=dt, employe_id=eid, magasin_id=mag_id))

        session.add_all([
            Journal(
                date_heure=d_minus(90),
                employe_id=e_patron.id,
                action="creation",
                entite="magasin",
                entite_id=mag_id,
                nouvelles_valeurs=json.dumps({"magasin": "ÉlectroTech Libreville", "licence": "ELTC-VIE-2026-ORNELLA"}, ensure_ascii=False),
                magasin_id=mag_id,
            ),
            Journal(
                date_heure=d_minus(2),
                employe_id=e_gerant.id,
                action="annulation",
                entite="vente",
                entite_id=3,
                anciennes_valeurs=json.dumps({"statut": "validee", "total": 510000}),
                nouvelles_valeurs=json.dumps({"statut": "annulee", "motif": "Client a changé pour le modèle 256Go"}, ensure_ascii=False),
                magasin_id=mag_id,
            ),
        ])

        session.commit()
    except Exception:
        session.rollback()
        raise


def migrate_demo_store_to_gabon(session: Session) -> None:
    """Migre uniquement le magasin de démo initial vers les références Gabon si présent."""
    old_patron = session.exec(select(User).where(User.email == "patron@electrotech.cm")).first()
    already_ga = session.exec(select(User).where(User.email == "patron@electrotech.ga")).first()
    if old_patron is None or already_ga is not None:
        return

    try:
        user_updates = [
            ("Ornella Mba Ondo", "patron@electrotech.ga", "patron@electrotech.cm", "Directrice / Patronne"),
            ("Rodrigue Ndong", "gerant@electrotech.ga", "gerant@electrotech.cm", "Responsable Stock & Achats"),
            ("Loïc Bongo-Mba", "caisse1@electrotech.ga", "koffi@electrotech.cm", "Caissier Principal"),
            ("Maëva Nzoghe", "caisse2@electrotech.ga", "chloe@electrotech.cm", "Caissière Comptoir"),
        ]
        for new_nom, new_email, old_email, new_poste in user_updates:
            u = session.exec(select(User).where(User.email == old_email)).first()
            if u:
                u.nom = new_nom
                u.email = new_email
                session.add(u)
                emp = session.exec(select(Employe).where(Employe.user_id == u.id)).first()
                if emp:
                    emp.poste = new_poste
                    session.add(emp)

        mag = session.exec(select(Magasin).where(Magasin.patron_id == old_patron.id)).first()
        if mag and mag.nom == "ÉlectroTech Akwa":
            mag.nom = "ÉlectroTech Libreville"
            mag.adresse = "Boulevard Triomphal, Quartier Glass, Libreville"
            mag.telephone = "+241 06 42 18 90"
            session.add(mag)

        session.commit()
    except Exception:
        session.rollback()
        raise
