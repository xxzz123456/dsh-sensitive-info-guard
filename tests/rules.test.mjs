import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText } from '../lib/rules.js';

const categories = (text) => scanText(text).map((item) => item.category);
const find = (text, category) => scanText(text).filter((item) => item.category === category);

test('身份证号：校验位正确才命中，且显示掩码', () => {
  const found = find('身份证 11010519491231002X 请核对', 'id-card');
  assert.equal(found.length, 1);
  assert.equal(found[0].match, '11010519491231002X');
  assert.match(found[0].display, /\*/);
  assert.ok(!found[0].display.includes('491231'));
  assert.equal(find('编号 110105194912310021（校验位错）', 'id-card').length, 0);
});

test('手机号与座机', () => {
  assert.equal(find('电话 13800138000', 'phone').length, 1);
  assert.equal(find('手机 +86 138-0013-8000', 'phone').length, 1);
  assert.equal(find('座机 010-12345678', 'phone').length, 1);
  assert.equal(find('订单号 3138001380001234', 'phone').length, 0);
  assert.match(find('电话 13800138000', 'phone')[0].display, /^138\*{4}8000$/);
});

test('银行卡按 Luhn 校验并掩码', () => {
  const found = find('卡号 4111 1111 1111 1111', 'bank-card');
  assert.equal(found.length, 1);
  assert.equal(found[0].display, '4111 **** **** 1111');
  assert.equal(find('卡号 4111 1111 1111 1112', 'bank-card').length, 0);
});

test('邮箱与密钥', () => {
  assert.deepEqual(categories('联系 zhang.san@example.com'), ['email']);
  const key = find('key: sk-1234567890abcdef1234567890abcdef', 'secret');
  assert.equal(key.length, 1);
  assert.ok(!key[0].display.includes('1234567890'));
  assert.equal(find('AKIAIOSFODNN7EXAMPLE', 'secret').length, 1);
  const pwd = find('密码是 Abcd1234! 请保管', 'secret');
  assert.equal(pwd.length, 1);
  assert.equal(pwd[0].match, 'Abcd1234!');
  assert.equal(find('-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtesttesttesttest\n-----END RSA PRIVATE KEY-----', 'secret').length, 1);
});

test('医院名称：识别具体医院，不误报普通说法', () => {
  assert.equal(find('我昨天去了北京协和医院复查', 'hospital')[0].match, '北京协和医院');
  assert.equal(find('东城区妇幼保健院', 'hospital')[0].match, '东城区妇幼保健院');
  assert.equal(find('在人民医院附近', 'hospital')[0].match, '人民医院');
  assert.equal(find('去医院看病', 'hospital').length, 0);
  assert.equal(find('这家三甲医院', 'hospital').length, 0);
  assert.equal(find('医院地址在哪里', 'hospital').length, 0);
});

test('详细地址：具体门牌/楼栋命中，区域级单独出现不命中', () => {
  assert.deepEqual(categories('我住在北京市朝阳区'), []);
  assert.deepEqual(categories('地址：北京市朝阳区'), []);
  assert.deepEqual(categories('地址：北京市朝阳区望京街道'), []);
  const full = find('我家住北京市朝阳区幸福路12号院3号楼2单元502室', 'address');
  assert.ok(full.length >= 1);
  assert.match(full[0].match, /幸福路/);
  assert.ok(find('在幸福路12号附近', 'address').some((x) => x.match.includes('幸福路12号')));
  assert.ok(find('阳光花园3号楼', 'address').some((x) => x.match.includes('阳光花园3号楼')));
  assert.ok(find('我住在和平路', 'address').some((x) => x.match === '和平路'));
  assert.equal(find('这个户型是3室2厅', 'address').length, 0);
  assert.equal(find('思路清晰，方案可行', 'address').length, 0);
  assert.equal(find('第3号文件', 'address').length, 0);
});

test('自定义敏感词', () => {
  const hits = scanText('项目代号 昆仑 已确定，昆仑计划继续', { extraTerms: ['昆仑'] });
  assert.equal(hits.filter((x) => x.category === 'custom').length, 2);
});

test('姓名：带称呼/标签与自报写法，掩码显示', () => {
  const names = (text) => find(text, 'name').map((item) => item.match);
  assert.deepEqual(names('姓名：张三'), ['张三']);
  assert.deepEqual(names('患者李四，男，45岁'), ['李四']);
  assert.deepEqual(names('联系人：王小明'), ['王小明']);
  assert.deepEqual(names('我叫欧阳娜娜'), ['欧阳娜娜']);
  assert.deepEqual(names('我是 John Smith'), ['John Smith']);
  assert.equal(find('姓名：张三', 'name')[0].display, '张*');
  assert.equal(find('姓名：王小明', 'name')[0].display, '王**');
  assert.equal(names('作者简介：本文介绍了一种方法').length, 0);
  assert.equal(names('医生建议患者复查，患者高热。').length, 0);
  assert.equal(names('我是程序员').length, 0);
});

test('姓名：结构化单元格里的纯姓名', () => {
  const bare = (text) => scanText(text, { bareNames: true }).filter((item) => item.category === 'name');
  assert.equal(bare('张三')[0].match, '张三');
  assert.equal(bare('李四')[0].display, '李*');
  assert.equal(bare('高血压').length, 0);
  assert.equal(bare('性别').length, 0);
  assert.equal(scanText('张三').length, 0);
});

test('位置：行列准确', () => {
  const found = find('第一行正常\n第二行电话 13800138000 结束', 'phone');
  assert.equal(found[0].line, 2);
  assert.equal(found[0].column, 7);
});
