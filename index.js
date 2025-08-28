const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder, ChannelType, PermissionsBitField } = require('discord.js');
const { google } = require('googleapis');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const TOKEN = "TON_TOKEN_ICI";
const CLIENT_ID = "TON_CLIENT_ID_ICI";
const GUILD_ID = "TON_GUILD_ID_ICI";

let queue = [];
let lounges = []; // liste des salons actifs

// --- Définition des commandes ---
const commands = [
  new SlashCommandBuilder().setName('queuejoin').setDescription('Rejoindre la file d’attente'),
  new SlashCommandBuilder().setName('queueleave').setDescription('Quitter la file d’attente'),
  new SlashCommandBuilder().setName('queuelist').setDescription('Voir la file d’attente'),
  new SlashCommandBuilder().setName('queuehost').setDescription('Rejoindre la file d’attente en tant que host'),
  new SlashCommandBuilder().setName('startlounge').setDescription('Démarrer la lounge immédiatement'),
  new SlashCommandBuilder()
    .setName('stoplounge')
    .setDescription('Arrêter un lounge ou tous les lounges (admin uniquement)')
    .addStringOption(option =>
      option.setName('lounge')
            .setDescription('Nom du salon à arrêter (laisser vide pour tous)'))
].map(cmd => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(TOKEN);
(async () => {
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
})();

client.once('ready', () => console.log(`LoungeQueueBot prêt !`));

const formatDate = (date) => {
  const pad = (n) => n.toString().padStart(2,'0');
  return `${date.getFullYear()}${pad(date.getMonth()+1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
};

// Fonction pour calculer MMR d’un joueur
function calculateMMR(player) {
  // Exemple simple : base MMR 1000 + 10 points par victoire simulée
  return player.wins ? 1000 + (player.wins * 10) : 1000;
}

async function handleFullQueue(interaction) {
  const guild = interaction.guild;
  const hostUser = queue.find(p => p.host) || queue[0];

  // Création du salon Lounge temporaire
  const channel = await guild.channels.create({
    name: `match-${formatDate(new Date())}`,
    type: ChannelType.GuildText
  });
  lounges.push(channel); // ajout à la liste des salons actifs

  await channel.send(`Match créé ! Participants : ${queue.map(u => `<@${u.id}>`).join(', ')}\nHost : ${hostUser.username}`);

  // Vote mode
  const voteMsg = await channel.send("Vote pour le mode : FFA 🅰️, 2v2 🅱️, 4v4 🇨, 6v6 🇩");
  await voteMsg.react("🅰️");
  await voteMsg.react("🅱️");
  await voteMsg.react("🇨");
  await voteMsg.react("🇩");

  // Ajout du MMR à chaque joueur
  queue.forEach(player => {
    player.mmr = calculateMMR(player);
  });

  // Création du Google Sheet
  const auth = new google.auth.GoogleAuth({
    keyFile: "credentials.json",
    scopes: ["https://www.googleapis.com/auth/drive","https://www.googleapis.com/auth/spreadsheets"]
  });
  const sheets = google.sheets({ version: "v4", auth });
  const drive = google.drive({ version: "v3", auth });

  const now = new Date();
  const pad2 = (n) => n.toString().padStart(2,'0');
  const niceDate = `${now.getFullYear()}-${pad2(now.getMonth()+1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const fileMetadata = {
    name: `Match ${niceDate}`,
    mimeType: 'application/vnd.google-apps.spreadsheet'
  };
  const file = await drive.files.create({ resource: fileMetadata, fields: 'id,webViewLink' });

  // Préparation des valeurs : pseudo et MMR
  const sheetValues = queue.map(u => [u.username, u.mmr]);
  await sheets.spreadsheets.values.update({
    spreadsheetId: file.data.id,
    range: 'A1:B1',
    valueInputOption: 'RAW',
    resource: { values: [['Joueur','MMR'], ...sheetValues] }
  });

  await channel.send(`Google Sheet temporaire créé : ${file.data.webViewLink}`);
}

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const member = await interaction.guild.members.fetch(interaction.user.id);
  const isAdmin = member.permissions.has(PermissionsBitField.Flags.Administrator);

  if (interaction.commandName === 'queuejoin') {
    if (queue.find(u => u.id === interaction.user.id)) return interaction.reply({ content: "Déjà dans la file.", ephemeral: true });
    queue.push({ id: interaction.user.id, username: interaction.user.username, host: false, wins: 0 });
    interaction.reply(`Vous avez rejoint la file (${queue.length}/12)`);
    if (queue.length === 12) await handleFullQueue(interaction);
  }

  if (interaction.commandName === 'queuehost') {
    if (queue.find(u => u.id === interaction.user.id)) return interaction.reply({ content: "Déjà dans la file.", ephemeral: true });
    queue.push({ id: interaction.user.id, username: interaction.user.username, host: true, wins: 0 });
    interaction.reply(`Vous avez rejoint la file en tant que host (${queue.length}/12)`);
    if (queue.length === 12) await handleFullQueue(interaction);
  }

  if (interaction.commandName === 'startlounge') {
    if (queue.length === 0) return interaction.reply({ content: "❌ La file est vide.", ephemeral: true });
    await handleFullQueue(interaction);
    interaction.reply({ content: "✅ Lounge démarrée.", ephemeral: true });
  }

  if (interaction.commandName === 'queueleave') {
    queue = queue.filter(u => u.id !== interaction.user.id);
    interaction.reply("Vous avez quitté la file.");
  }

  if (interaction.commandName === 'queuelist') {
    if (queue.length === 0) return interaction.reply("La file est vide.");
    const embed = new EmbedBuilder()
      .setTitle("File d’attente")
      .setDescription(queue.map((p,i)=>`${i+1}. ${p.username}${p.host ? ' (Host)' : ''} | MMR: ${p.mmr || 1000}`).join("\n"))
      .setColor(0x3498DB);
    interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === 'stoplounge') {
    if (!isAdmin) return interaction.reply({ content: "❌ Vous n'avez pas la permission d'utiliser cette commande.", ephemeral: true });

    const loungeName = interaction.options.getString('lounge');
    const guild = interaction.guild;

    if (lounges.length === 0) return interaction.reply({ content: "❌ Aucune lounge active.", ephemeral: true });

    if (loungeName) {
      const channel = lounges.find(c => c.name === loungeName);
      if (!channel) return interaction.reply({ content: `❌ Salon ${loungeName} non trouvé.`, ephemeral: true });
      await channel.delete('Lounge stoppée par un administrateur');
      lounges = lounges.filter(c => c.id !== channel.id);
      interaction.reply({ content: `✅ Lounge ${loungeName} arrêtée.` });
    } else {
      for (const channel of lounges) {
        await channel.delete('Lounge stoppée par un administrateur');
      }
      lounges = [];
      interaction.reply({ content: `✅ Toutes les lounges ont été arrêtées.` });
    }
  }
});

client.login(TOKEN);