import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import LidMapping from "../../models/LidMapping";
import Ticket from "../../models/Ticket";
import Message from "../../models/Message";
import ContactCustomField from "../../models/ContactCustomField";
import TicketNote from "../../models/TicketNote";
import Schedule from "../../models/Schedule";
import TicketTag from "../../models/TicketTag";
import TicketTraking from "../../models/TicketTraking";
import UserRating from "../../models/UserRating";
import { getIO } from "../../libs/socket";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { logger } from "../../utils/logger";
import { Op, QueryTypes } from "sequelize";
import sequelize from "../../database";

export interface ResolvedIdentity {
  phoneNumber: string;
  lid?: string;
  isLid: boolean;
  wasResolved: boolean;
}

export class IdentityResolverService {
  /**
   * Guarda o actualiza un mapeo persistente de (LID <-> Phone)
   */
  public static async saveLidMapping(
    companyId: number,
    lid: string,
    phoneNumber: string
  ): Promise<void> {
    if (!companyId || !lid || !phoneNumber) return;
    const cleanLid = lid.replace(/@.*$/, "").replace(/\D/g, "");
    const cleanPhone = phoneNumber.replace(/@.*$/, "").replace(/\D/g, "");

    if (!cleanLid || !cleanPhone || cleanLid === cleanPhone || cleanPhone.length < 8 || cleanPhone.length > 14) {
      return;
    }

    try {
      const [mapping, created] = await LidMapping.findOrCreate({
        where: { companyId, lid: cleanLid },
        defaults: {
          companyId,
          lid: cleanLid,
          phoneNumber: cleanPhone
        }
      });

      if (!created && mapping.phoneNumber !== cleanPhone) {
        await mapping.update({ phoneNumber: cleanPhone });
        logger.info(`🔄 [IdentityResolver] Mapeo actualizado en BD: LID ${cleanLid} -> ${cleanPhone}`);
      } else if (created) {
        logger.info(`✨ [IdentityResolver] Nuevo mapeo persistido en BD: LID ${cleanLid} -> ${cleanPhone}`);
      }

      // Actualizar también en el contacto si ya existe con este número
      const existingContact = await Contact.findOne({
        where: { companyId, number: cleanPhone }
      });
      if (existingContact && existingContact.lid !== cleanLid) {
        await existingContact.update({ lid: cleanLid });
        logger.info(`📱 [IdentityResolver] Contacto ${existingContact.id} enlazado con LID ${cleanLid}`);
      }
    } catch (err) {
      logger.error("Error en saveLidMapping:", err);
    }
  }

  /**
   * Resuelve cualquier identificador (JID, LID, Phone) al número telefónico real.
   * Consulta recursivamente:
   * 1. Parámetros directos o metadatos (senderPn, participantPn, remoteJidAlt)
   * 2. Tabla LidMappings en PostgreSQL
   * 3. Tabla Contacts con campo lid
   * 4. Almacén de sesiones Baileys (wbot authState o Whatsapps session)
   */
  public static async resolve(
    identifier: string,
    companyId: number,
    options?: {
      wbot?: any;
      metadata?: any;
    }
  ): Promise<ResolvedIdentity> {
    const raw = (identifier || "").trim();
    const clean = raw.replace(/@.*$/, "").replace(/\D/g, "");

    // Si es vacío o inválido
    if (!clean) {
      return { phoneNumber: clean, isLid: false, wasResolved: false };
    }

    // Comprobar si es un LID:
    // - Termina en @lid
    // - O tiene longitud >= 14 y NO termina en @s.whatsapp.net ni @g.us
    const isLid = raw.endsWith("@lid") || (clean.length >= 14 && !raw.includes("@s.whatsapp.net") && !raw.includes("@g.us"));

    if (!isLid) {
      return { phoneNumber: clean, lid: undefined, isLid: false, wasResolved: false };
    }

    const cleanLid = clean;

    // 1. Revisar metadatos explícitos pasados (Evolution o Baileys)
    const meta = options?.metadata;
    if (meta) {
      const candidatePn =
        meta.key?.senderPn ||
        meta.senderPn ||
        meta.key?.participantPn ||
        meta.participantPn ||
        (meta.key?.remoteJidAlt && !meta.key.remoteJidAlt.endsWith("@lid") ? meta.key.remoteJidAlt : null) ||
        (meta.remoteJidAlt && !meta.remoteJidAlt.endsWith("@lid") ? meta.remoteJidAlt : null);

      if (candidatePn) {
        const phone = candidatePn.replace(/@.*$/, "").replace(/\D/g, "");
        if (phone && phone.length >= 8 && phone.length <= 14 && phone !== cleanLid) {
          logger.info(`🎯 [IdentityResolver] Resuelto desde metadatos directos: LID ${cleanLid} -> ${phone}`);
          // Guardar en background
          IdentityResolverService.saveLidMapping(companyId, cleanLid, phone).catch(() => {});
          return { phoneNumber: phone, lid: cleanLid, isLid: true, wasResolved: true };
        }
      }
    }

    // 2. Revisar en tabla LidMappings de PostgreSQL
    try {
      const mapping = await LidMapping.findOne({
        where: { companyId, lid: cleanLid }
      });
      if (mapping && mapping.phoneNumber) {
        const phone = mapping.phoneNumber.replace(/\D/g, "");
        if (phone && phone.length >= 8 && phone.length <= 14 && phone !== cleanLid) {
          logger.info(`⚡ [IdentityResolver] Resuelto desde tabla LidMappings: LID ${cleanLid} -> ${phone}`);
          return { phoneNumber: phone, lid: cleanLid, isLid: true, wasResolved: true };
        }
      }
    } catch (e) {}

    // 3. Revisar en tabla Contacts si algún contacto ya tiene registrado este LID y tiene número real
    try {
      const existingContact = await Contact.findOne({
        where: { companyId, lid: cleanLid },
        attributes: ["id", "number", "lid"]
      });
      if (existingContact && existingContact.number) {
        const phone = existingContact.number.replace(/\D/g, "");
        if (phone && phone.length >= 8 && phone.length <= 14 && phone !== cleanLid) {
          logger.info(`👥 [IdentityResolver] Resuelto desde Contact existente (${existingContact.id}): LID ${cleanLid} -> ${phone}`);
          IdentityResolverService.saveLidMapping(companyId, cleanLid, phone).catch(() => {});
          return { phoneNumber: phone, lid: cleanLid, isLid: true, wasResolved: true };
        }
      }
    } catch (e) {}

    // 4. Intentar con el motor Baileys authState en memoria
    const wbot = options?.wbot;
    if (wbot?.authState?.keys?.get) {
      try {
        const mapping = await wbot.authState.keys.get("lid-mapping", [
          `${cleanLid}_reverse`,
          cleanLid
        ]);
        const candidate = mapping?.[`${cleanLid}_reverse`] || mapping?.[cleanLid];
        if (candidate) {
          const phone = String(candidate).replace(/\D/g, "");
          if (phone && phone.length >= 8 && phone.length <= 14 && phone !== cleanLid) {
            logger.info(`🔍 [IdentityResolver] Resuelto vía Baileys authState: LID ${cleanLid} -> ${phone}`);
            IdentityResolverService.saveLidMapping(companyId, cleanLid, phone).catch(() => {});
            return { phoneNumber: phone, lid: cleanLid, isLid: true, wasResolved: true };
          }
        }
      } catch (e) {}
    }

    // 5. Intentar desde la sesión persistida de Whatsapp
    const whatsappId = wbot?.id;
    if (whatsappId) {
      try {
        const whatsapp = await Whatsapp.findByPk(whatsappId, { attributes: ["session"] });
        if (whatsapp?.session) {
          const sess = JSON.parse(whatsapp.session);
          const candidate =
            sess.keys?.lidMapping?.[`${cleanLid}_reverse`] ||
            sess.keys?.lidMapping?.[cleanLid];
          if (candidate) {
            const phone = String(candidate).replace(/\D/g, "");
            if (phone && phone.length >= 8 && phone.length <= 14 && phone !== cleanLid) {
              logger.info(`📦 [IdentityResolver] Resuelto vía Whatsapp session JSON: LID ${cleanLid} -> ${phone}`);
              IdentityResolverService.saveLidMapping(companyId, cleanLid, phone).catch(() => {});
              return { phoneNumber: phone, lid: cleanLid, isLid: true, wasResolved: true };
            }
          }
        }
      } catch (e) {}
    }

    // No se pudo resolver todavía (queda pendiente para auto-healing)
    return { phoneNumber: cleanLid, lid: cleanLid, isLid: true, wasResolved: false };
  }

  /**
   * Método A: Verifica y normaliza un número de teléfono usando onWhatsApp.
   * Si el cliente escribe un número local (ej: 997506255 de 9 dígitos sin prefijo),
   * deduce el prefijo de país (ej: 51 Perú) y valida directamente contra WhatsApp.
   */
  public static async verifyAndNormalizePhoneNumber(
    rawNumber: string,
    companyId: number,
    wbot?: any
  ): Promise<string> {
    if (!rawNumber) return rawNumber;
    const cleanDigits = rawNumber.replace(/\D/g, "");
    if (!cleanDigits) return rawNumber;

    // Si ya viene con prefijo internacional completo (>= 11 dígitos, ej: 51997506255)
    if (cleanDigits.length >= 11) {
      if (wbot?.onWhatsApp) {
        try {
          const [verified] = await wbot.onWhatsApp(`${cleanDigits}@s.whatsapp.net`);
          if (verified?.exists && verified.jid) {
            const normalized = verified.jid.replace(/@.*$/, "").replace(/\D/g, "");
            logger.info(`🎯 [onWhatsApp] Número internacional ya válido: ${normalized}`);
            return normalized;
          }
        } catch (e) {}
      }
      return cleanDigits;
    }

    // Si tiene entre 8 y 10 dígitos (formato local típico sin prefijo de país, ej. 9 dígitos en Perú)
    if (cleanDigits.length >= 8 && cleanDigits.length <= 10) {
      let countryPrefix = "51"; // Default Perú
      try {
        const botId = wbot?.user?.id || "";
        const botDigits = botId.replace(/\D/g, "");
        if (botDigits.startsWith("51")) {
          countryPrefix = "51";
        } else if (botDigits.length >= 10) {
          countryPrefix = botDigits.substring(0, 2);
        }
      } catch (e) {}

      const candidateWithPrefix = `${countryPrefix}${cleanDigits}`;

      // 1. Probar validación nativa con WhatsApp usando onWhatsApp (Método A)
      if (wbot?.onWhatsApp) {
        try {
          const [verified] = await wbot.onWhatsApp(`${candidateWithPrefix}@s.whatsapp.net`);
          if (verified?.exists && verified.jid) {
            const finalNormalized = verified.jid.replace(/@.*$/, "").replace(/\D/g, "");
            logger.info(
              `🎯 [IdentityResolver - Método A] onWhatsApp validó número local ${cleanDigits} con prefijo ${countryPrefix} -> ${finalNormalized}`
            );
            return finalNormalized;
          }
        } catch (e) {
          logger.warn(`Error en onWhatsApp para ${candidateWithPrefix}:`, e);
        }
      }

      // 2. Si no hubo respuesta de red pero es número celular típico de Perú (9 dígitos empezando en 9)
      if (cleanDigits.length === 9 && cleanDigits.startsWith("9")) {
        return `51${cleanDigits}`;
      }
    }

    return cleanDigits;
  }

  /**
   * Verificación silenciosa: comprueba en WhatsApp (onWhatsApp / lidMapping / LidMappings)
   * si el número proporcionado existe y si su LID coincide con el lidNumber del remitente.
   */
  public static async verifyPhoneBelongsToLid(
    rawNumber: string,
    lidNumber: string,
    companyId: number,
    wbot?: any
  ): Promise<{
    accepted: boolean;
    normalized: string;
    confirmedMatch: boolean | null;
    reason?: "NOT_ON_WHATSAPP" | "LID_MISMATCH";
  }> {
    const cleanLid = String(lidNumber || "").replace(/@.*$/, "").replace(/\D/g, "");
    const normalized = await IdentityResolverService.verifyAndNormalizePhoneNumber(
      rawNumber,
      companyId,
      wbot
    );

    if (!normalized || normalized.length < 8) {
      return { accepted: false, normalized: normalized || rawNumber, confirmedMatch: false, reason: "NOT_ON_WHATSAPP" };
    }

    let confirmedMatch: boolean | null = null;

    // 1. Verificar existencia y posible LID devuelto directamente por onWhatsApp
    if (wbot?.onWhatsApp) {
      try {
        const [verified] = await wbot.onWhatsApp(`${normalized}@s.whatsapp.net`);
        if (!verified || verified.exists === false) {
          logger.warn(`🚫 [Verificación Silenciosa] Número ${normalized} no existe en WhatsApp (LID ${cleanLid})`);
          return { accepted: false, normalized, confirmedMatch: false, reason: "NOT_ON_WHATSAPP" };
        }
        if (verified.lid) {
          const verifiedLid = String(verified.lid).replace(/@.*$/, "").replace(/\D/g, "");
          if (verifiedLid && cleanLid) {
            if (verifiedLid !== cleanLid) {
              logger.warn(`🚫 [Verificación Silenciosa] Mismatch onWhatsApp: número ${normalized} tiene LID ${verifiedLid}, remitente es ${cleanLid}`);
              return { accepted: false, normalized, confirmedMatch: false, reason: "LID_MISMATCH" };
            }
            confirmedMatch = true;
            logger.info(`✅ [Verificación Silenciosa] Match confirmado por onWhatsApp: ${normalized} === LID ${cleanLid}`);
          }
        }
      } catch (e) {
        logger.warn(`Error en verificación silenciosa onWhatsApp para ${normalized}:`, e);
      }
    }

    // 2. Verificar en signalRepository.lidMapping (Baileys v6/v7)
    if (confirmedMatch === null && wbot?.signalRepository?.lidMapping?.getLIDForPN) {
      try {
        const mappedLidRaw = await wbot.signalRepository.lidMapping.getLIDForPN(`${normalized}@s.whatsapp.net`);
        if (mappedLidRaw) {
          const mappedLid = String(mappedLidRaw).replace(/@.*$/, "").replace(/\D/g, "");
          if (mappedLid && cleanLid) {
            if (mappedLid !== cleanLid) {
              logger.warn(`🚫 [Verificación Silenciosa] Mismatch signalRepository: número ${normalized} tiene LID ${mappedLid}, remitente es ${cleanLid}`);
              return { accepted: false, normalized, confirmedMatch: false, reason: "LID_MISMATCH" };
            }
            confirmedMatch = true;
            logger.info(`✅ [Verificación Silenciosa] Match confirmado por signalRepository: ${normalized} === LID ${cleanLid}`);
          }
        }
      } catch (e) {}
    }

    // 3. Verificar en tabla LidMappings local si ese número ya pertenece a otro LID
    if (confirmedMatch === null && cleanLid) {
      try {
        const existingMapping = await LidMapping.findOne({
          where: { companyId, phoneNumber: normalized }
        });
        if (existingMapping?.lid) {
          const dbLid = String(existingMapping.lid).replace(/@.*$/, "").replace(/\D/g, "");
          if (dbLid && dbLid !== cleanLid) {
            logger.warn(`🚫 [Verificación Silenciosa] Mismatch LidMappings BD: número ${normalized} ya pertenece a LID ${dbLid}, remitente es ${cleanLid}`);
            return { accepted: false, normalized, confirmedMatch: false, reason: "LID_MISMATCH" };
          }
          if (dbLid === cleanLid) {
            confirmedMatch = true;
          }
        }
      } catch (e) {}
    }

    return { accepted: true, normalized, confirmedMatch };
  }

  /**
   * Ejecuta la auto-fusión transparente de un contacto/ticket provisional que se creó con LID
   * cuando por fin se descubre su número telefónico real.
   */
  public static async autoMergeIfDuplicate(
    companyId: number,
    realPhone: string,
    lidNumber: string
  ): Promise<Contact | null> {
    if (!companyId || !realPhone || !lidNumber || realPhone === lidNumber) return null;

    const cleanReal = realPhone.replace(/@.*$/, "").replace(/\D/g, "");
    const cleanLid = lidNumber.replace(/@.*$/, "").replace(/\D/g, "");

    if (!cleanReal || !cleanLid || cleanReal === cleanLid) return null;

    try {
      // Buscar si existe un contacto con el número real
      const realContact = await Contact.findOne({
        where: { companyId, number: cleanReal }
      });

      // Buscar si existe un contacto huérfano cuyo número o lid coincida con el LID,
      // o con la versión sin prefijo de país (ej. 997506255 vs 51997506255)
      const shortNumber = (cleanReal.startsWith("51") && cleanReal.length === 11) ? cleanReal.substring(2) : null;
      const lidContact = await Contact.findOne({
        where: {
          companyId,
          [Op.or]: [
            { number: cleanLid },
            ...(shortNumber ? [{ number: shortNumber }] : []),
            ...(cleanLid ? [{ lid: cleanLid }] : [])
          ]
        }
      });

      if (!realContact || !lidContact || realContact.id === lidContact.id) {
        // Si solo existe el real, aseguramos su campo lid
        if (realContact && realContact.lid !== cleanLid) {
          await realContact.update({ lid: cleanLid });
        }
        return realContact;
      }

      logger.info(
        `🔄 [AutoMerge] FUSIONANDO AUTOMÁTICAMENTE Contacto LID ${lidContact.id} (${lidContact.number}) -> Contacto Real ${realContact.id} (${realContact.number})`
      );

      // Si el contacto real tiene por nombre solo números y el contacto LID tiene un nombre real legible, conservar el nombre real
      if (
        lidContact.name &&
        lidContact.name !== lidContact.number &&
        (realContact.name === realContact.number || /^\d+$/.test(realContact.name) || realContact.name === 'Contacto WhatsApp')
      ) {
        await realContact.update({ name: lidContact.name, lid: cleanLid });
      } else {
        await realContact.update({ lid: cleanLid });
      }

      // 1. Obtener los tickets de ambos contactos
      const realTicket = await Ticket.findOne({
        where: { contactId: realContact.id, companyId },
        order: [["updatedAt", "DESC"]]
      });

      const lidTickets = await Ticket.findAll({
        where: { contactId: lidContact.id, companyId }
      });

      // Si el contacto real ya tiene un ticket, unificar los mensajes en el ticket real para no violar unique constraint
      if (realTicket) {
        for (const lTicket of lidTickets) {
          await Message.update(
            { ticketId: realTicket.id, contactId: realContact.id },
            { where: { ticketId: lTicket.id, companyId } }
          );

          // Transferir notas y recordatorios al ticket real
          await TicketNote.update(
            { ticketId: realTicket.id, contactId: realContact.id },
            { where: { ticketId: lTicket.id } }
          );
          await Schedule.update(
            { ticketId: realTicket.id, contactId: realContact.id },
            { where: { ticketId: lTicket.id, companyId } }
          );

          // Conservar el último mensaje si el ticket real aún no tenía o el del LID es más reciente
          if (
            lTicket.lastMessage &&
            (!realTicket.lastMessage ||
              (lTicket.updatedAt && realTicket.updatedAt && lTicket.updatedAt > realTicket.updatedAt))
          ) {
            await realTicket.update({
              lastMessage: lTicket.lastMessage
            });
          }

          // Limpiar dependencias con llave foránea antes de destruir el ticket temporal
          await TicketTag.destroy({ where: { ticketId: lTicket.id } });
          await TicketTraking.destroy({ where: { ticketId: lTicket.id } });
          await UserRating.destroy({ where: { ticketId: lTicket.id } });

          try {
            const io = getIO();
            const deleteRoom = io
              .to(`company-${companyId}-mainchannel`)
              .to(`company-${companyId}-${lTicket.status}`)
              .to(lTicket.id.toString());
            if (lTicket.queueId) {
              deleteRoom.to(`queue-${lTicket.queueId}-${lTicket.status}`);
            }
            deleteRoom.emit(`company-${companyId}-ticket`, {
              action: "delete",
              ticketId: lTicket.id,
              mergedIntoTicketUuid: realTicket.uuid,
              mergedIntoTicketId: realTicket.id
            });
            await lTicket.destroy();
          } catch (eTicketDestroy) {
            logger.warn("Error destruyendo ticket temporal fusionado:", eTicketDestroy);
          }
        }
        try {
          const fullRealTicket = await ShowTicketService(realTicket.id, companyId);
          if (fullRealTicket) {
            const io = getIO();
            io.to(`company-${companyId}-mainchannel`)
              .to(`company-${companyId}-${fullRealTicket.status}`)
              .to(fullRealTicket.id.toString())
              .emit(`company-${companyId}-ticket`, {
                action: "update",
                ticket: fullRealTicket
              });
          }
        } catch (eEmitReal) {
          logger.warn("Error emitiendo actualización de ticket real fusionado:", eEmitReal);
        }
      } else {
        // Si el real no tenía ticket, traspasar el ticket de LID al real
        await Ticket.update(
          { contactId: realContact.id },
          { where: { contactId: lidContact.id, companyId } }
        );
        await TicketNote.update(
          { contactId: realContact.id },
          { where: { contactId: lidContact.id } }
        );
        await Schedule.update(
          { contactId: realContact.id },
          { where: { contactId: lidContact.id, companyId } }
        );
        for (const lTicket of lidTickets) {
          try {
            const fullTransferredTicket = await ShowTicketService(lTicket.id, companyId);
            if (fullTransferredTicket) {
              const io = getIO();
              io.to(`company-${companyId}-mainchannel`)
                .to(`company-${companyId}-${fullTransferredTicket.status}`)
                .to(fullTransferredTicket.id.toString())
                .emit(`company-${companyId}-ticket`, {
                  action: "update",
                  ticket: fullTransferredTicket
                });
            }
          } catch (eEmitTransfer) {
            logger.warn("Error emitiendo ticket traspasado:", eEmitTransfer);
          }
        }
      }

      // Persistir también en LidMappings para futuras resoluciones instantáneas
      await IdentityResolverService.saveLidMapping(companyId, cleanLid, cleanReal).catch(() => {});

      // 2. Asegurar que todos los mensajes pendientes queden asociados al contacto real
      await Message.update(
        { contactId: realContact.id },
        { where: { contactId: lidContact.id, companyId } }
      );

      // 3. Copiar campos personalizados o guardarlos
      try {
        await ContactCustomField.findOrCreate({
          where: { contactId: realContact.id, name: "LID WhatsApp" },
          defaults: { contactId: realContact.id, name: "LID WhatsApp", value: cleanLid }
        });
      } catch (e) {}

      // 5. Eliminar el contacto provisional huérfano
      const oldContactId = lidContact.id;
      try {
        await ContactCustomField.destroy({ where: { contactId: oldContactId } });
        await lidContact.destroy();

        // 6. Notificar por Sockets para actualizar el frontend al instante
        const io = getIO();
        io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
          action: "delete",
          contactId: oldContactId
        });

        await realContact.reload({ include: ["extraInfo"] });
        io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
          action: "update",
          contact: realContact
        });

        logger.info(`✅ [AutoMerge] Fusión completada con éxito. Contacto ${oldContactId} unificado en ${realContact.id}`);
      } catch (eDestroy) {
        logger.error("Error al eliminar contacto duplicado en autoMerge:", eDestroy);
      }

      return realContact;
    } catch (err) {
      logger.error("Error en autoMergeIfDuplicate:", err);
      return null;
    }
  }

  /**
   * Busca y fusiona automáticamente todos los pares confirmados (LID <-> Número real)
   * vía LidMappings o campo Contacts.lid.
   */
  public static async autoMergeConfirmedDuplicates(): Promise<number> {
    try {
      const pairs = await sequelize.query<{
        companyId: number;
        realPhone: string;
        lidNumber: string;
      }>(
        `
        SELECT DISTINCT
          c_lid."companyId" AS "companyId",
          c_real.number AS "realPhone",
          c_lid.number AS "lidNumber"
        FROM "Contacts" c_lid
        LEFT JOIN "LidMappings" lm
          ON lm.lid = c_lid.number AND lm."companyId" = c_lid."companyId"
        INNER JOIN "Contacts" c_real
          ON c_real."companyId" = c_lid."companyId"
          AND c_real.id <> c_lid.id
          AND c_real."isGroup" = false
          AND LENGTH(REGEXP_REPLACE(c_real.number, '\\D', '', 'g')) BETWEEN 8 AND 13
          AND (c_real.number = lm."phoneNumber" OR c_real.lid = c_lid.number)
        WHERE LENGTH(REGEXP_REPLACE(c_lid.number, '\\D', '', 'g')) >= 14
          AND c_lid."isGroup" = false
        ORDER BY c_lid."companyId", c_real.number
        `,
        { type: QueryTypes.SELECT }
      );

      if (!pairs.length) return 0;

      let mergedCount = 0;
      for (const pair of pairs) {
        const res = await this.autoMergeIfDuplicate(
          pair.companyId,
          pair.realPhone,
          pair.lidNumber
        );
        if (res) mergedCount++;
      }

      if (mergedCount > 0) {
        logger.info(`✅ [AutoMergeJob] Pares LID confirmados unificados automáticamente: ${mergedCount}`);
      }
      return mergedCount;
    } catch (err) {
      logger.error("Error en autoMergeConfirmedDuplicates:", err);
      return 0;
    }
  }
}
