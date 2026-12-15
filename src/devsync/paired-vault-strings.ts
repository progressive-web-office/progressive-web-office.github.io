/** DEVSYNC-014: strings kept separate for the shared browser-vault action. */
import { getLocale } from '../i18n';

const strings = {
  en: {
    noPair:'Pair this device first.', noPeers:'No paired device is known. Add a device first.', peer:'Choose the intended paired device. Confirm its identity through a separate trusted channel.', role:'Exchange one selected vault with another device.', send:'Send this vault', receive:'Receive into this vault',
    codeMode:'Exchange a private session code with the intended device using a separate trusted channel.', create:'Create a code', enter:'Enter a code',
    showCode:'Copy this private code to the intended device, then continue. Anyone with the code can join this session.', enterCode:'Enter the private code received from the other device.', invalid:'Invalid code.',
    waiting:'Waiting for the other device. Cancel stops the session.', cancel:'Cancel', connected:'Connected. Confirm the other device through your separate channel.',
    senderConfirm:'Send the selected vault to the device holding this code? The receiver must also agree.',
    receiverConfirm:'Accept this vault from the device holding the code? You will choose how to store it after receipt.',
    transfer:'Transferring one vault…', sent:'The bytes reached the other device. Its local save is not confirmed.',
    password:'Vault password', choose:'How should the received vault be stored?', copy:'Create an independent copy', replace:'Replace the selected vault after preserving a copy',
    copyName:'Name of the independent copy', oldName:'Name of the safety copy of the current vault', conflict:'The selected vault changed since confirmation. It was not replaced; the sender still has its copy.',
    saved:'The selected vault was saved. Its previous version was preserved as an independent copy.', copied:'The received vault was saved as an independent copy.',
    different:'The vault types do not match.', failed:'The exchange did not complete. The other device may still hold its original.',
  },
  fr: {
    noPair:'Appairez d’abord cet appareil.', noPeers:'Aucun appareil appairé connu. Ajoutez d’abord un appareil.', peer:'Choisissez l’appareil appairé destinataire. Confirmez son identité par un canal séparé de confiance.', role:'Échanger un seul coffre sélectionné avec un autre appareil.', send:'Envoyer ce coffre', receive:'Recevoir dans ce coffre',
    codeMode:'Transmettez un code privé de session à l’appareil voulu par un canal séparé de confiance.', create:'Créer un code', enter:'Saisir un code',
    showCode:'Copiez ce code privé à l’appareil voulu, puis continuez. Toute personne ayant le code peut rejoindre la session.', enterCode:'Saisissez le code privé reçu de l’autre appareil.', invalid:'Code invalide.',
    waiting:'En attente de l’autre appareil. Annuler arrête la session.', cancel:'Annuler', connected:'Connecté. Confirmez l’identité de l’autre appareil par votre canal séparé.',
    senderConfirm:'Envoyer le coffre sélectionné à l’appareil qui possède ce code ? Le destinataire devra également accepter.',
    receiverConfirm:'Accepter ce coffre de l’appareil qui possède le code ? Vous choisirez son stockage après réception.',
    transfer:'Transfert d’un coffre en cours…', sent:'Les octets ont atteint l’autre appareil. Son enregistrement local n’est pas confirmé.',
    password:'Mot de passe du coffre', choose:'Comment conserver le coffre reçu ?', copy:'Créer une copie indépendante', replace:'Remplacer le coffre sélectionné après conservation d’une copie',
    copyName:'Nom de la copie indépendante', oldName:'Nom de la copie de sécurité du coffre actuel', conflict:'Le coffre sélectionné a changé depuis la confirmation. Il n’a pas été remplacé ; l’expéditeur conserve sa version.',
    saved:'Le coffre sélectionné est enregistré. Sa version précédente est conservée dans une copie indépendante.', copied:'Le coffre reçu est enregistré dans une copie indépendante.',
    different:'Les types de coffre ne correspondent pas.', failed:'L’échange n’a pas abouti. L’autre appareil peut encore conserver son original.',
  },
  zh: {
    noPair:'请先配对此设备。', noPeers:'没有已知的配对设备，请先添加设备。', peer:'选择目标配对设备，并通过独立可信渠道确认其身份。', role:'与另一台设备交换一个选定的保险库。', send:'发送此保险库', receive:'接收到此保险库',
    codeMode:'通过独立可信渠道将会话私有码发送给目标设备。', create:'创建代码', enter:'输入代码',
    showCode:'将此私有码复制给目标设备后继续。任何知道代码的人都可以加入。', enterCode:'输入从另一台设备收到的私有码。', invalid:'代码无效。',
    waiting:'正在等待另一台设备。取消将停止会话。', cancel:'取消', connected:'已连接。请通过独立渠道确认另一台设备的身份。',
    senderConfirm:'向持有此代码的设备发送选定的保险库？接收方也必须同意。',
    receiverConfirm:'接受来自持有代码设备的保险库？接收后可以选择保存方式。',
    transfer:'正在传输一个保险库…', sent:'数据已到达另一台设备，尚未确认其本地保存。',
    password:'保险库密码', choose:'如何保存接收的保险库？', copy:'创建独立副本', replace:'保留副本后替换选定的保险库',
    copyName:'独立副本名称', oldName:'当前保险库的安全副本名称', conflict:'确认后选定的保险库已更改，未替换；发送方仍保留原始版本。',
    saved:'已保存选定的保险库。之前的版本已保留为独立副本。', copied:'已将接收的保险库保存为独立副本。',
    different:'保险库类型不匹配。', failed:'交换未完成。另一台设备可能仍保留原始版本。',
  },
};
export const vaultMessages = () => strings[getLocale()];
