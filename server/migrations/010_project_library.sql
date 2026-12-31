-- 项目元件库：每个项目一份、随项目共享给所有协作成员（Gerber 导入反推的封装写在这里）
ALTER TABLE mh_projects ADD COLUMN library LONGTEXT NULL;
